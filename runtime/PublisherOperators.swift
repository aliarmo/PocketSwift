// Each call to sink gets its own subscription. On this single-threaded
// executor publishers may deliver values, finish, fail or cancel recursively
// before the call to observe returns its cancellation token.
private final class PublisherSlot {
  private var generation=0
  private var token:AnyCancellable?
  private(set) var done=false
  func install(_ subscribe:()->AnyCancellable){
    guard !done else{return}
    generation &+= 1
    let id=generation
    token?.cancel()
    token=nil
    let current=subscribe()
    if generation==id && !done {token=current}
    else {current.cancel()}
  }
  func cancel(){
    done=true
    token?.cancel()
    token=nil
  }
}

struct Deferred<Upstream:Publisher>:PocketSource{
  typealias Output=Upstream.Output
  typealias Failure=Upstream.Failure
  let createPublisher:()->Upstream
  init(createPublisher:@escaping()->Upstream){self.createPublisher=createPublisher}
  func eraseToAnyPublisher()->AnyPublisher<Output,Failure>{
    AnyPublisher(source:ObjectIdentifier(Upstream.self)){finish,receive in
      createPublisher().eraseToAnyPublisher().observe(finish,receive)
    }
  }
}
extension Publisher{
  func subscribe(on queue:DispatchQueue)->AnyPublisher<Output,Failure>{
    let stream=eraseToAnyPublisher()
    return AnyPublisher(source:stream.source){finish,receive in
      let slot=PublisherSlot()
      queue.async{
        slot.install {
          stream.observe({result in
            guard !slot.done else{return}
            slot.cancel()
            finish(result)
          },{value in if !slot.done{receive(value)}})
        }
      }
      return AnyCancellable{slot.cancel()}
    }
  }
  func receive(on queue:DispatchQueue)->AnyPublisher<Output,Failure>{
    let stream=eraseToAnyPublisher()
    return AnyPublisher(source:stream.source){finish,receive in
      let slot=PublisherSlot()
      slot.install {
        stream.observe({result in
          queue.async{
            guard !slot.done else{return}
            slot.cancel()
            finish(result)
          }
        },{value in queue.async{if !slot.done{receive(value)}}})
      }
      return AnyCancellable{slot.cancel()}
    }
  }
}

private struct CombinedSource:Hashable {
  let first,second:AnyHashable
}
extension Publishers {
  struct CombineLatest<A:Publisher,B:Publisher>:PocketSource where A.Failure==B.Failure {
    typealias Output=(A.Output,B.Output)
    typealias Failure=A.Failure
    let a:A,b:B
    init(_ a:A,_ b:B){self.a=a;self.b=b}
    func eraseToAnyPublisher()->AnyPublisher<Output,Failure>{
      let left=a.eraseToAnyPublisher(),right=b.eraseToAnyPublisher()
      let source=CombinedSource(first:left.source,second:right.source)
      return AnyPublisher(source:source){end,receive in
        // nil from the publisher and the absence of a first value differ.
        var latestA:A.Output?,latestB:B.Output?
        let l=PublisherSlot(),r=PublisherSlot()
        var finished=false
        func cancel(){
          finished=true
          l.cancel()
          r.cancel()
        }
        func complete(_ side:PublisherSlot,_ result:Subscribers.Completion<Failure>){
          guard !finished,!side.done else{return}
          switch result {
          case .finished:
            side.cancel()
            guard l.done && r.done else{return}
          case .failure:break
          }
          cancel()
          end(result)
        }
        l.install {
          left.observe({complete(l,$0)}){value in
            guard !finished,!l.done else{return}
            latestA = .some(value)
            if let latestB {receive((value,latestB))}
          }
        }
        r.install {
          right.observe({complete(r,$0)}){value in
            guard !finished,!r.done else{return}
            latestB = .some(value)
            if let latestA {receive((latestA,value))}
          }
        }
        return AnyCancellable(cancel)
      }
    }
  }
}

extension Publisher {
  func combineLatest<P:Publisher>(_ other:P)->Publishers.CombineLatest<Self,P> where P.Failure==Failure {
    .init(self,other)
  }
  func combineLatest<P:Publisher,T>(_ other:P,_ transform:@escaping(Output,P.Output)->T)->AnyPublisher<T,Failure> where P.Failure==Failure {
    combineLatest(other).map{transform($0.0,$0.1)}
  }
  func debounce<S>(for interval:DispatchTimeInterval,scheduler:S)->AnyPublisher<Output,Failure>{
    debounce(for:interval.seconds,scheduler:scheduler)
  }
  func debounce<S>(for interval:Double,scheduler:S)->AnyPublisher<Output,Failure>{
    let base=eraseToAnyPublisher()
    return AnyPublisher(source:base.source){ finish,receive in
      var pending:DispatchWorkItem?
      let source=base.observe({event in
        pending?.cancel()
        pending=nil
        finish(event)
      }){value in
        pending?.cancel()
        let item=DispatchWorkItem{pending=nil;receive(value)}
        pending=item
        DispatchQueue.main.asyncAfter(deadline:.now()+max(0,interval),execute:item)
      }
      return AnyCancellable{pending?.cancel();pending=nil;source.cancel()}
    }
  }
}

// A replacement can arrive while attaching (or cancelling) its predecessor.
// Publish the new identity first, so synchronous callbacks from the old
// publisher cannot deliver stale values or finish the new subscription.
private final class LatestSubscription<Inner:Publisher> {
  typealias Completion=Subscribers.Completion<Inner.Failure>
  private let parent=PublisherSlot()
  private var current:PublisherSlot?
  private let finish:(Completion)->Void
  private let deliver:(Inner.Output)->Void
  private var stopped=false

  init(finish:@escaping(Completion)->Void,deliver:@escaping(Inner.Output)->Void){
    self.finish=finish
    self.deliver=deliver
  }
  func start(_ upstream:AnyPublisher<Inner,Inner.Failure>){
    parent.install {
      upstream.observe({[weak self] event in
        guard let self,!parent.done,!stopped else{return}
        switch event{
        case .failure:complete(event)
        case .finished:
          parent.cancel()
          if current==nil{complete(.finished)}
        }
      },{[weak self] inner in self?.replace(with:inner)})
    }
  }
  private func replace(with inner:Inner){
    guard !stopped,!parent.done else{return}
    let old=current,slot=PublisherSlot()
    current=slot
    old?.cancel()
    slot.install {
      inner.sink(receiveCompletion:{[weak self,weak slot] event in
        guard let self,let slot,current===slot,!stopped else{return}
        switch event{
        case .failure:complete(event)
        case .finished:
          current=nil
          slot.cancel()
          if parent.done{complete(.finished)}
        }
      },receiveValue:{[weak self,weak slot] value in
        guard let self,let slot,current===slot,!stopped else{return}
        deliver(value)
      })
    }
  }
  private func complete(_ event:Completion){
    guard !stopped else{return}
    cancel()
    finish(event)
  }
  func cancel(){
    guard !stopped else{return}
    stopped=true
    parent.cancel()
    current?.cancel()
    current=nil
  }
}

private final class FlatMapSubscription<Input,Inner:Publisher> {
  typealias Completion=Subscribers.Completion<Inner.Failure>
  let transform:(Input)->Inner
  let deliver:(Inner.Output)->Void
  let finish:(Completion)->Void
  private let limit:Int
  private let parent=PublisherSlot()
  private var children:[Int:PublisherSlot]=[:]
  private var pending=[Input]()
  private var next=0
  private var busy=false
  private var ended=false
  private var stopped=false

  init(limit:Subscribers.Demand,transform:@escaping(Input)->Inner,
       finish:@escaping(Completion)->Void,deliver:@escaping(Inner.Output)->Void){
    self.limit=limit.max ?? Int.max
    self.transform=transform
    self.finish=finish
    self.deliver=deliver
  }
  func start(_ base:AnyPublisher<Input,Inner.Failure>){
    parent.install {
      base.observe({[weak self] result in
        guard let self,!ended,!stopped else{return}
        ended=true
        parent.cancel()
        switch result{
        case .failure:complete(result)
        case .finished:drain()
        }
      },{[weak self] value in
        guard let self,!ended,!stopped else{return}
        pending.append(value)
        drain()
      })
    }
  }
  private func drain(){
    guard !busy,!stopped else{return}
    busy=true
    // A synchronous inner completion can re-enter drain. Continue in this
    // loop to keep a long sequence of Just/Empty publishers off the stack.
    var consumed=0
    while !stopped,children.count<limit,consumed<pending.count {
      let input=pending[consumed]
      consumed+=1
      next &+= 1
      let id=next,slot=PublisherSlot()
      children[id]=slot
      slot.install{
        transform(input).sink(receiveCompletion:{[weak self] completion in
          guard let self,!stopped,let token=children.removeValue(forKey:id) else{return}
          token.cancel()
          switch completion{
          case .failure:complete(completion)
          case .finished:drain()
          }
        },receiveValue:{[weak self] value in
          guard let self,!stopped,children[id] != nil else{return}
          deliver(value)
        })
      }
    }
    if consumed>0 && !stopped {pending.removeFirst(consumed)}
    busy=false
    if !stopped,ended,children.isEmpty,pending.isEmpty{complete(.finished)}
  }
  private func complete(_ completion:Completion){
    guard !stopped else{return}
    cancel()
    finish(completion)
  }
  func cancel(){
    guard !stopped else{return}
    stopped=true
    parent.cancel()
    let active=children.values
    children.removeAll()
    pending.removeAll()
    for token in active{token.cancel()}
  }
}

private final class SharedSubscription<Output,Failure:Error>{
  typealias Stream=AnyPublisher<Output,Failure>
  private let base:Stream
  private let relay=PassthroughSubject<Output,Failure>()
  private var connection:PublisherSlot?
  private var subscribers=0
  init(_ base:Stream){self.base=base}
  func attach(_ finish:@escaping (Stream.Completion)->Void,
              _ deliver:@escaping(Output)->Void)->AnyCancellable{
    let token=relay.sink(receiveCompletion:finish,receiveValue:deliver)
    subscribers+=1
    if connection==nil && relay.terminal==nil{
      let slot=PublisherSlot()
      connection=slot
      slot.install{
        base.observe({[weak self] completion in
          guard let self else{return}
          relay.send(completion:completion)
          connection?.cancel()
          connection=nil
        },{[weak self] value in self?.relay.send(value)})
      }
    }
    return AnyCancellable{
      token.cancel()
      self.subscribers-=1
      if self.subscribers==0{
        self.connection?.cancel()
        self.connection=nil
      }
    }
  }
}

struct Fail<Output,Failure:Error>:PocketSource {
  let error:Failure
  init(error:Failure){self.error=error}
  func eraseToAnyPublisher()->AnyPublisher<Output,Failure>{
    AnyPublisher(source:ObjectIdentifier(Self.self)){finish,_ in
      finish(.failure(error))
      return AnyCancellable{}
    }
  }
}

extension Publisher {
  func first(where test:@escaping(Output)->Bool)->AnyPublisher<Output,Failure>{
    let base=eraseToAnyPublisher()
    return AnyPublisher(source:base.source){finish,receive in
      let slot=PublisherSlot()
      slot.install{
        base.observe({[weak slot] completion in
          guard let slot,!slot.done else{return}
          slot.cancel()
          finish(completion)
        },{[weak slot] value in
          guard let slot,!slot.done,test(value) else{return}
          slot.cancel()
          receive(value)
          finish(.finished)
        })
      }
      return AnyCancellable{slot.cancel()}
    }
  }
  func first()->AnyPublisher<Output,Failure>{first{_ in true}}
  func merge<P:Publisher>(with other:P)->AnyPublisher<Output,Failure>
    where P.Output==Output,P.Failure==Failure {
    Publishers.Merge(self,other).eraseToAnyPublisher()
  }
  func mapError<E:Error>(_ transform:@escaping(Failure)->E)->AnyPublisher<Output,E>{
    let base=eraseToAnyPublisher()
    return AnyPublisher<Output,E>(source:base.source){finish,deliver in
      base.observe({result in
        switch result {
        case .finished:finish(.finished)
        case .failure(let error):finish(.failure(transform(error)))
        }
      },deliver)
    }
  }
  func `catch`<P:Publisher>(_ handler:@escaping(Failure)->P)->AnyPublisher<Output,P.Failure>
    where P.Output==Output{
    let base=eraseToAnyPublisher()
    return AnyPublisher<Output,P.Failure>(source:base.source){finish,deliver in
      let slot=PublisherSlot()
      slot.install{
        base.observe({[weak slot] result in
          guard let slot,!slot.done else{return}
          switch result{
          case .finished:slot.cancel();finish(.finished)
          case .failure(let error):
            slot.install{
              handler(error).sink(receiveCompletion:{[weak slot] replacement in
                guard let slot,!slot.done else{return}
                slot.cancel()
                finish(replacement)
              },receiveValue:deliver)
            }
          }
        },deliver)
      }
      return AnyCancellable{slot.cancel()}
    }
  }
  func replaceError(with output:Output)->AnyPublisher<Output,Never>{self.catch{_ in Just(output)}}
  func share()->AnyPublisher<Output,Failure>{
    let owner=SharedSubscription(eraseToAnyPublisher())
    return AnyPublisher(source:ObjectIdentifier(owner),observe:owner.attach)
  }
  func subscribe<S:Subject>(_ target:S)->AnyCancellable where S.Output==Output,S.Failure==Failure {
    sink(receiveCompletion:{target.send(completion:$0)},receiveValue:{target.send($0)})
  }
  @_disfavoredOverload func flatMap<P:Publisher>(maxPublishers:Subscribers.Demand = .unlimited,
                            _ transform:@escaping(Output)->P)->AnyPublisher<P.Output,Failure>
    where P.Failure==Never {
    flatMap(maxPublishers:maxPublishers){value in transform(value).setFailureType(to:Failure.self)}
  }
  func flatMap<P:Publisher>(maxPublishers:Subscribers.Demand = .unlimited,
                            _ transform:@escaping(Output)->P)->AnyPublisher<P.Output,Failure>
    where Failure==P.Failure {
    let base=eraseToAnyPublisher()
    return AnyPublisher<P.Output,Failure>(source:base.source){finish,deliver in
      let state=FlatMapSubscription(limit:maxPublishers,transform:transform,finish:finish,deliver:deliver)
      state.start(base)
      return AnyCancellable{state.cancel()}
    }
  }
}
extension Publishers{
  typealias Map<Upstream:Publisher,Output> = AnyPublisher<Output,Upstream.Failure>
  struct SwitchToLatest<Inner:Publisher,Upstream:Publisher>:PocketSource
    where Upstream.Output==Inner,Upstream.Failure==Inner.Failure {
    typealias Output=Inner.Output
    typealias Failure=Inner.Failure
    let upstream:Upstream
    init(upstream:Upstream){self.upstream=upstream}
    func eraseToAnyPublisher()->AnyPublisher<Output,Failure>{
      let source=upstream.eraseToAnyPublisher()
      return AnyPublisher(source:source.source){finish,deliver in
        let state=LatestSubscription<Inner>(finish:finish,deliver:deliver)
        state.start(source)
        return AnyCancellable{state.cancel()}
      }
    }
  }
  struct Merge<A:Publisher,B:Publisher>:PocketSource where A.Output==B.Output,A.Failure==B.Failure {
    typealias Output=A.Output
    typealias Failure=A.Failure
    let a:A,b:B
    init(_ first:A,_ second:B){a=first;b=second}
    func eraseToAnyPublisher()->AnyPublisher<Output,Failure>{
      MergeMany([a.eraseToAnyPublisher(),b.eraseToAnyPublisher()]).eraseToAnyPublisher()
    }
  }
  struct MergeMany<Upstream:Publisher>:PocketSource{
    typealias Output=Upstream.Output
    typealias Failure=Upstream.Failure
    let publishers:[Upstream]
    init(_ upstream:Upstream...){publishers=upstream}
    init<S:Swift.Sequence>(_ sequence:S) where S.Element==Upstream{publishers=Array(sequence)}
    func eraseToAnyPublisher()->AnyPublisher<Output,Failure>{
      let streams=publishers.map{$0.eraseToAnyPublisher()}
      let key=streams.map(\.source)
      return AnyPublisher(source:key){finish,receive in
        if streams.isEmpty{finish(.finished);return AnyCancellable{}}
        let slots=streams.map{_ in PublisherSlot()}
        var remaining=slots.count
        for (i,stream) in streams.enumerated() where !slots[i].done {
          let slot=slots[i]
          slot.install{
            stream.observe({event in
              guard !slot.done else{return}
              slot.cancel()
              switch event{
              case .failure:slots.forEach{$0.cancel()};finish(event)
              case .finished:
                remaining-=1
                if remaining==0{finish(.finished)}
              }
            },{value in if !slot.done{receive(value)}})
          }
        }
        return AnyCancellable{slots.forEach{$0.cancel()}}
      }
    }
  }
}
extension Publisher where Output:Publisher,Failure==Output.Failure {
  func switchToLatest()->Publishers.SwitchToLatest<Output,Self>{.init(upstream:self)}
}
extension Publisher where Failure==Never,Output:Publisher {
  @_disfavoredOverload func switchToLatest()->Publishers.SwitchToLatest<Output,AnyPublisher<Output,Output.Failure>>{
    setFailureType(to:Output.Failure.self).switchToLatest()
  }
}
extension Publisher where Failure==Never{
  func setFailureType<E:Error>(to:E.Type)->AnyPublisher<Output,E>{
    let base=eraseToAnyPublisher()
    return AnyPublisher<Output,E>(source:base.source){finish,deliver in
      base.observe({_ in finish(.finished)},deliver)
    }
  }
  @_disfavoredOverload func flatMap<P:Publisher>(maxPublishers:Subscribers.Demand = .unlimited,
                    _ transform:@escaping(Output)->P)->AnyPublisher<P.Output,P.Failure>{
    setFailureType(to:P.Failure.self).flatMap(maxPublishers:maxPublishers,transform)
  }
  func assign<Root:AnyObject>(to path:ReferenceWritableKeyPath<Root,Output>,on object:Root)->AnyCancellable{
    var current:Root?=object
    let token=sink(receiveCompletion:{_ in current=nil},receiveValue:{current?[keyPath:path]=$0})
    return AnyCancellable{current=nil;token.cancel()}
  }
}
