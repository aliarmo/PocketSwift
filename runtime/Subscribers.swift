// Combine's typed subscriber interface and the bridge's single-worker
// callbacks meet here. Keep the usual sink path free of demand bookkeeping.
protocol Subscriber<Input,Failure> {
  associatedtype Input
  associatedtype Failure:Error
  func receive(subscription:any PocketCombineSubscription)
  func receive(_ input:Input)->Subscribers.Demand
  func receive(completion:Subscribers.Completion<Failure>)
}

extension Subscribers.Demand {
  static func +(lhs:Self,rhs:Self)->Self {
    guard let a=lhs.max,let b=rhs.max else{return .unlimited}
    let (total,overflow)=a.addingReportingOverflow(b)
    return overflow ? .unlimited:.max(total)
  }
  static func -(lhs:Self,rhs:Self)->Self {
    guard let a=lhs.max else{return .unlimited}
    return .max(a - (rhs.max ?? a))
  }
  static func +=(lhs:inout Self,rhs:Self){lhs=lhs+rhs}
  static func -=(lhs:inout Self,rhs:Self){lhs=lhs-rhs}
  static func +(lhs:Self,rhs:Int)->Self{lhs + .max(rhs)}
  static func -(lhs:Self,rhs:Int)->Self{lhs - .max(rhs)}
  static func +=(lhs:inout Self,rhs:Int){lhs=lhs+rhs}
  static func -=(lhs:inout Self,rhs:Int){lhs=lhs-rhs}
}

extension Subscribers {
  final class Sink<Input,Failure:Error>:Subscriber,Cancellable {
    private var end:((Completion<Failure>)->Void)?
    private var value:((Input)->Void)?
    private var subscription:(any PocketCombineSubscription)?
    init(receiveCompletion:@escaping(Completion<Failure>)->Void,receiveValue:@escaping(Input)->Void){
      end=receiveCompletion
      value=receiveValue
    }
    func receive(subscription:any PocketCombineSubscription){
      guard self.subscription==nil,end != nil else{subscription.cancel();return}
      self.subscription=subscription
      subscription.request(.unlimited)
    }
    func receive(_ input:Input)->Demand{
      value?(input)
      return .none
    }
    func receive(completion:Completion<Failure>){
      let notify=end
      end=nil
      value=nil
      subscription=nil
      notify?(completion)
    }
    func cancel(){
      let current=subscription
      end=nil
      value=nil
      subscription=nil
      current?.cancel()
    }
  }
}

struct AnySubscriber<Input,Failure:Error>:Subscriber {
  private let attach:(any PocketCombineSubscription)->Void
  private let value:(Input)->Subscribers.Demand
  private let complete:(Subscribers.Completion<Failure>)->Void
  init<S:Subscriber>(_ subscriber:S) where Input==S.Input,Failure==S.Failure {
    attach=subscriber.receive(subscription:)
    value=subscriber.receive(_:)
    complete=subscriber.receive(completion:)
  }
  init(receiveSubscription:((any PocketCombineSubscription)->Void)?=nil,
       receiveValue:((Input)->Subscribers.Demand)?=nil,
       receiveCompletion:((Subscribers.Completion<Failure>)->Void)?=nil){
    attach=receiveSubscription ?? {_ in}
    value=receiveValue ?? {_ in .none}
    complete=receiveCompletion ?? {_ in}
  }
  func receive(subscription:any PocketCombineSubscription){attach(subscription)}
  func receive(_ input:Input)->Subscribers.Demand{value(input)}
  func receive(completion:Subscribers.Completion<Failure>){complete(completion)}
}

extension Publisher {
  func subscribe<S:Subscriber>(_ subscriber:S) where S.Input==Output,S.Failure==Failure{
    receive(subscriber:subscriber)
  }
  func eraseToAnyPublisher()->AnyPublisher<Output,Failure>{
    let identity=(self as? AnyHashable) ?? AnyHashable(String(reflecting:self))
    return AnyPublisher(source:identity){end,value in
      let sink=Subscribers.Sink<Output,Failure>(receiveCompletion:end,receiveValue:value)
      self.receive(subscriber:sink)
      return AnyCancellable(sink)
    }
  }
}

// A hot publisher delivers only when the subscriber has remaining demand.
// Assign the token after subscribe returns, unless a callback has already
// cancelled or completed the subscription synchronously.
private final class CallbackSubscription<S:Subscriber>:PocketCombineSubscription {
  private var subscriber:S?
  private var token:AnyCancellable?
  private var demand=Subscribers.Demand.none
  init(_ subscriber:S){self.subscriber=subscriber}
  func attach(_ source:AnyPublisher<S.Input,S.Failure>){
    subscriber?.receive(subscription:self)
    guard subscriber != nil else{return}
    let task=source.observe({[weak self] event in
      guard let self,let subscriber=self.subscriber else{return}
      self.subscriber=nil
      self.token=nil
      subscriber.receive(completion:event)
    },{[weak self] input in
      guard let self,let subscriber=self.subscriber,demand > .none else{return}
      demand-=1
      let more=subscriber.receive(input)
      demand+=more
    })
    if subscriber != nil {token=task}else{task.cancel()}
  }
  func request(_ more:Subscribers.Demand){demand+=more}
  func cancel(){
    subscriber=nil
    token?.cancel()
    token=nil
  }
}
extension PocketSource {
  func receive<S:Subscriber>(subscriber:S) where S.Input==Output,S.Failure==Failure{
    CallbackSubscription(subscriber).attach(eraseToAnyPublisher())
  }
}

private final class SequenceSubscription<Elements:Swift.Sequence,S:Subscriber>:PocketCombineSubscription
  where S.Input==Elements.Element {
  private var subscriber:S?
  private var iterator:Elements.Iterator
  private var buffered:Elements.Element?
  private var demand=Subscribers.Demand.none
  private var delivering=false
  init(_ sequence:Elements,_ subscriber:S){
    self.subscriber=subscriber
    iterator=sequence.makeIterator()
  }
  func request(_ more:Subscribers.Demand){
    demand+=more
    guard !delivering,demand > .none else{return}
    delivering=true
    defer{delivering=false}
    while let target=subscriber{
      // Peek once so a subscriber requesting exactly N items from a
      // sequence of N still sees completion, without needing request(N+1).
      guard let next=buffered ?? iterator.next() else{
        subscriber=nil
        target.receive(completion:.finished)
        return
      }
      guard demand > .none else{buffered = .some(next);return}
      buffered=nil
      demand-=1
      let extra=target.receive(next)
      demand+=extra
    }
  }
  func cancel(){subscriber=nil;buffered=nil}
}
extension Publishers {
  struct Sequence<Elements:Swift.Sequence,Failure:Error>:Publisher {
    typealias Output=Elements.Element
    let sequence:Elements
    func receive<S:Subscriber>(subscriber:S) where S.Input==Output,S.Failure==Failure {
      subscriber.receive(subscription:SequenceSubscription(sequence,subscriber))
    }
    func eraseToAnyPublisher()->AnyPublisher<Output,Failure>{
      let identity=(sequence as? AnyHashable) ?? AnyHashable(String(reflecting:Elements.self))
      return AnyPublisher(source:identity){end,value in
        let sink=Subscribers.Sink<Output,Failure>(receiveCompletion:end,receiveValue:value)
        self.receive(subscriber:sink)
        return AnyCancellable(sink)
      }
    }
  }
}
extension Swift.Sequence {
  var publisher:Publishers.Sequence<Self,Never>{.init(sequence:self)}
}

extension Publishers {
  struct HandleEvents<Upstream:Publisher>:Publisher {
    typealias Output=Upstream.Output
    typealias Failure=Upstream.Failure
    let upstream:Upstream
    let receiveSubscription:((any PocketCombineSubscription)->Void)?
    let receiveOutput:((Output)->Void)?
    let receiveCompletion:((Subscribers.Completion<Failure>)->Void)?
    let receiveCancel:(()->Void)?
    let receiveRequest:((Subscribers.Demand)->Void)?
    func receive<S:Subscriber>(subscriber:S) where S.Input==Output,S.Failure==Failure {
      upstream.receive(subscriber:EventsBridge(subscriber,self))
    }
    func eraseToAnyPublisher()->AnyPublisher<Output,Failure>{
      AnyPublisher(source:upstream.eraseToAnyPublisher().source){end,value in
        let sink=Subscribers.Sink<Output,Failure>(receiveCompletion:end,receiveValue:value)
        self.receive(subscriber:sink)
        return AnyCancellable(sink)
      }
    }
  }
}

// Forward the downstream demand unchanged, including demand returned
// directly by receive(_:). A cancellation inside a callback takes effect
// before the next value is delivered.
private final class EventsBridge<S:Subscriber,P:Publisher>:Subscriber,PocketCombineSubscription
where S.Input==P.Output,S.Failure==P.Failure {
  typealias Input=S.Input
  typealias Failure=S.Failure
  private var target:S?
  private var source:(any PocketCombineSubscription)?
  private let events:Publishers.HandleEvents<P>
  init(_ subscriber:S,_ events:Publishers.HandleEvents<P>){target=subscriber;self.events=events}
  func receive(subscription:any PocketCombineSubscription){
    guard source==nil,target != nil else{subscription.cancel();return}
    source=subscription
    events.receiveSubscription?(subscription)
    target?.receive(subscription:self)
  }
  func receive(_ input:Input)->Subscribers.Demand {
    guard target != nil else{return .none}
    events.receiveOutput?(input)
    let more=target?.receive(input) ?? .none
    if more > .none {events.receiveRequest?(more)}
    return more
  }
  func receive(completion:Subscribers.Completion<Failure>){
    guard let downstream=target else{return}
    target=nil
    source=nil
    events.receiveCompletion?(completion)
    downstream.receive(completion:completion)
  }
  func request(_ demand:Subscribers.Demand){
    guard target != nil else{return}
    events.receiveRequest?(demand)
    source?.request(demand)
  }
  func cancel(){
    guard target != nil else{return}
    target=nil
    events.receiveCancel?()
    source?.cancel()
    source=nil
  }
}
extension Publisher {
  func handleEvents(receiveSubscription:((any PocketCombineSubscription)->Void)?=nil,
                    receiveOutput:((Output)->Void)?=nil,
                    receiveCompletion:((Subscribers.Completion<Failure>)->Void)?=nil,
                    receiveCancel:(()->Void)?=nil,
                    receiveRequest:((Subscribers.Demand)->Void)?=nil)->Publishers.HandleEvents<Self>{
    .init(upstream:self,receiveSubscription:receiveSubscription,receiveOutput:receiveOutput,
          receiveCompletion:receiveCompletion,receiveCancel:receiveCancel,receiveRequest:receiveRequest)
  }
}
extension Publisher {
  func collect()->AnyPublisher<[Output],Failure>{batch(nil)}
  func collect(_ count:Int)->AnyPublisher<[Output],Failure>{batch(max(1,count))}
  private func batch(_ limit:Int?)->AnyPublisher<[Output],Failure>{
    let base=eraseToAnyPublisher()
    return AnyPublisher<[Output],Failure>(source:base.source){finish,deliver in
      var pending=[Output]()
      return base.observe({end in
        if case .finished=end,limit==nil || !pending.isEmpty {deliver(pending)}
        pending.removeAll()
        finish(end)
      },{item in
        pending.append(item)
        if pending.count==limit{
          let values=pending
          pending=[]
          deliver(values)
        }
      })
    }
  }
}
