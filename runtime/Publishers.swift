// Synchronous, single-worker publishers. Each subscriber owns its own
// operator state, and cancellation also removes the upstream subscription.
protocol Cancellable { func cancel() }
protocol PocketCombineSubscription:Cancellable { func request(_ demand:Subscribers.Demand) }
final class AnyCancellable: Hashable, Cancellable {
  private var end: (() -> Void)?
  init(_ end: @escaping () -> Void) { self.end = end }
  convenience init<C:Cancellable>(_ other:C){self.init{other.cancel()}}
  static func ==(lhs: AnyCancellable, rhs: AnyCancellable) -> Bool { lhs === rhs }
  func hash(into hasher: inout Hasher) { hasher.combine(ObjectIdentifier(self)) }
  func cancel() {
    let action = end
    end = nil
    action?()
  }
  func store(in set: inout Set<AnyCancellable>) { set.insert(self) }
  func store(in array: inout [AnyCancellable]) { array.append(self) }
  deinit { cancel() }
}

protocol Publisher<Output,Failure> {
  associatedtype Output
  associatedtype Failure: Error
  func receive<S:Subscriber>(subscriber:S) where S.Input==Output,S.Failure==Failure
  func eraseToAnyPublisher() -> AnyPublisher<Output, Failure>
}
// Existing bridge operators are callback-based. App-defined publishers
// provide receive(subscriber:) instead, as in Combine.
protocol PocketSource:Publisher {}
enum Publishers {}
protocol Scheduler {}
extension DispatchQueue:Scheduler {}
extension Timer.Scheduler:Scheduler {}
enum Subscribers {
  struct Demand:Comparable,Hashable {
    let max:Int?
    static let unlimited=Demand(max:nil)
    static let none=Demand(max:0)
    static func max(_ count:Int)->Self {Demand(max:Swift.max(0,count))}
    static func < (a:Self,b:Self)->Bool{
      guard let lhs=a.max else{return false}
      return b.max.map{lhs<$0} ?? true
    }
  }
  enum Completion<Failure:Error> {
    case finished, failure(Failure)
  }
}
struct AnyPublisher<Output, Failure: Error>: PocketSource {
  typealias Completion=Subscribers.Completion<Failure>
  let source: AnyHashable
  let observe: (@escaping (Completion)->Void,@escaping (Output)->Void)->AnyCancellable
  init(source:AnyHashable,subscribe:@escaping (@escaping (Output)->Void)->AnyCancellable){
    self.source=source
    self.observe={ _,deliver in subscribe(deliver) }
  }
  init(source:AnyHashable,observe:@escaping (@escaping (Completion)->Void,@escaping (Output)->Void)->AnyCancellable){
    self.source=source
    self.observe=observe
  }
  fileprivate func subscribe(_ deliver:@escaping (Output)->Void)->AnyCancellable{
    observe({_ in},deliver)
  }
  func eraseToAnyPublisher() -> Self { self }
}
extension Publisher {
  func sink(receiveCompletion:@escaping (Subscribers.Completion<Failure>)->Void,
            receiveValue:@escaping (Output)->Void)->AnyCancellable{
    eraseToAnyPublisher().observe(receiveCompletion,receiveValue)
  }
  @_disfavoredOverload func receive(on loop:Timer.Scheduler)->Self{self}
  func receive<S:Scheduler>(on scheduler:S)->Self{self}
  func map<T>(_ transform:@escaping (Output)->T)->AnyPublisher<T,Failure>{
    let base=eraseToAnyPublisher()
    return AnyPublisher<T,Failure>(source:base.source){finish,deliver in
      base.observe(finish){deliver(transform($0))}
    }
  }
  func map<T>(_ keyPath:KeyPath<Output,T>)->AnyPublisher<T,Failure>{
    map{$0[keyPath:keyPath]}
  }
  func compactMap<T>(_ transform:@escaping (Output)->T?)->AnyPublisher<T,Failure>{
    let base=eraseToAnyPublisher()
    return AnyPublisher<T,Failure>(source:base.source){finish,deliver in
      base.observe(finish){if let result=transform($0){deliver(result)}}
    }
  }
  func filter(_ test:@escaping (Output)->Bool)->AnyPublisher<Output,Failure>{
    let base=eraseToAnyPublisher()
    return AnyPublisher<Output,Failure>(source:base.source){finish,deliver in
      base.observe(finish){if test($0){deliver($0)}}
    }
  }
  func tryMap<T>(_ transform:@escaping (Output)throws->T)->AnyPublisher<T,Error>{
    let base=eraseToAnyPublisher()
    return AnyPublisher<T,Error>(source:base.source){ finish,deliver in
      var done=false
      var upstream:AnyCancellable?
      upstream=base.observe({completion in
        guard !done else{return}
        done=true
        switch completion {
        case .finished:finish(.finished)
        case .failure(let error):finish(.failure(error))
        }
        upstream=nil
      },{value in
        guard !done else{return}
        do{deliver(try transform(value))}
        catch{done=true;upstream?.cancel();upstream=nil;finish(.failure(error))}
      })
      if done {upstream?.cancel();upstream=nil}
      return AnyCancellable{done=true;upstream?.cancel();upstream=nil}
    }
  }
}
let previewNotifications=PassthroughSubject<(ObjectIdentifier,Any),Never>()
private struct ObserverSource:Hashable {
  let owner:ObjectIdentifier
  let event:String
  let object:ObjectIdentifier?
}
extension AnyPublisher {
  init(owner:AnyObject,event:String,object:AnyObject?,subscribe:@escaping (@escaping (Output)->Void)->AnyCancellable){
    let identity=ObserverSource(owner:ObjectIdentifier(owner),event:event,object:object.map(ObjectIdentifier.init))
    self.init(source:identity,subscribe:subscribe)
  }
}
extension Publisher where Failure == Never {
  func throttle(for interval:Timer.Scheduler.SchedulerTimeType.Stride,scheduler:Timer.Scheduler,
                latest:Bool)->AnyPublisher<Output,Never>{
    let base=eraseToAnyPublisher()
    return AnyPublisher(source:base.source){ receive in
      var next=0.0
      var buffered:Output?
      var alarm:Timer?
      let stride=max(0,interval.duration)
      let source=base.subscribe{value in
        let now=uptime()
        if now>=next {
          alarm?.invalidate()
          alarm=nil
          buffered=nil
          next=now+stride
          receive(value)
        }else if alarm==nil {
          buffered = .some(value)
          alarm=Timer.scheduledTimer(withTimeInterval:next-now,repeats:false){_ in
            alarm=nil
            if let value=buffered {
              buffered=nil
              next=uptime()+stride
              receive(value)
            }
          }
        }else if latest {buffered = .some(value)}
      }
      return AnyCancellable{alarm?.invalidate();alarm=nil;buffered=nil;source.cancel()}
    }
  }
  func delay(for interval:Timer.Scheduler.SchedulerTimeType.Stride,scheduler:Timer.Scheduler)->AnyPublisher<Output,Never>{
    let base=eraseToAnyPublisher()
    return AnyPublisher(source:base.source){ receive in
      var pending:[ObjectIdentifier:Timer]=[:]
      let source=base.subscribe{value in
        let alarm=Timer.scheduledTimer(withTimeInterval:max(0,interval.duration),repeats:false){timer in
          pending.removeValue(forKey:ObjectIdentifier(timer))
          receive(value)
        }
        pending[ObjectIdentifier(alarm)]=alarm
      }
      return AnyCancellable{pending.values.forEach{$0.invalidate()};pending.removeAll();source.cancel()}
    }
  }
  func sink(receiveValue: @escaping (Output) -> Void) -> AnyCancellable {
    eraseToAnyPublisher().subscribe(receiveValue)
  }
  func dropFirst(_ count: Int = 1) -> AnyPublisher<Output, Never> {
    let base = eraseToAnyPublisher()
    return AnyPublisher(source: base.source) { receive in
      var remaining = count
      return base.subscribe { value in
        if remaining > 0 { remaining -= 1 }
        else { receive(value) }
      }
    }
  }
}
extension Publisher {
  func removeDuplicates() -> AnyPublisher<Output, Failure> where Output: Equatable {
    let base = eraseToAnyPublisher()
    return AnyPublisher(source: base.source) { finish,receive in
      var previous: Output?
      return base.observe(finish) { value in
        guard previous != .some(value) else { return }
        previous = .some(value)
        receive(value)
      }
    }
  }
}

// Like Combine.Future the closure runs once, eagerly. Late subscribers get
// the same result, and cancelling one subscriber does not cancel the rest.
final class Future<Output,Failure:Error>:PocketSource {
  typealias Promise = (Result<Output,Failure>)->Void
  private var result: Result<Output,Failure>?
  private var observers=[Int:Promise]()
  private var sequence=0
  init(_ attemptToFulfill: @escaping (@escaping Promise)->Void) {
    attemptToFulfill { [weak self] result in
      guard let self, self.result == nil else{return}
      self.result=result
      for id in observers.keys.sorted() { observers.removeValue(forKey:id)?(result) }
    }
  }
  func eraseToAnyPublisher()->AnyPublisher<Output,Failure>{
    AnyPublisher(source:ObjectIdentifier(self)){ finish,deliver in
      let receive:Promise={ result in
        switch result{
        case .success(let value): deliver(value); finish(.finished)
        case .failure(let error): finish(.failure(error))
        }
      }
      if let result=self.result { receive(result);return AnyCancellable{} }
      self.sequence &+= 1
      let id=self.sequence
      self.observers[id]=receive
      return AnyCancellable{self.observers[id]=nil}
    }
  }
}

protocol Subject<Output,Failure>:AnyObject,PocketSource {
  func send(_ value:Output)
  func send(completion:Subscribers.Completion<Failure>)
}
final class PassthroughSubject<Output, Failure: Error>: Subject {
  typealias Completion=Subscribers.Completion<Failure>
  private var sequence = 0
  private var callbacks: [Int:(value:(Output)->Void,finish:(Completion)->Void)] = [:]
  private(set) var terminal:Completion?
  func send(_ value: Output) {
    for id in callbacks.keys.sorted() { callbacks[id]?.value(value) }
  }
  func send(completion:Completion) {
    guard terminal==nil else{return}
    terminal=completion
    for id in callbacks.keys.sorted(){callbacks.removeValue(forKey:id)?.finish(completion)}
  }
  func send() where Output == Void { send(()) }
  func eraseToAnyPublisher() -> AnyPublisher<Output, Failure> {
    AnyPublisher(source: ObjectIdentifier(self)) { finish,receive in
      if let completion=self.terminal{finish(completion);return AnyCancellable{}}
      self.sequence &+= 1
      let id = self.sequence
      self.callbacks[id] = (receive,finish)
      return AnyCancellable { self.callbacks[id] = nil }
    }
  }
}

final class CurrentValueSubject<Output, Failure: Error>: Subject {
  private let events = PassthroughSubject<Output, Failure>()
  var value: Output { didSet { events.send(value) } }
  init(_ value: Output) { self.value = value }
  func send(_ input: Output) { value = input }
  func send(completion:Subscribers.Completion<Failure>){events.send(completion:completion)}
  func eraseToAnyPublisher() -> AnyPublisher<Output, Failure> {
    AnyPublisher(source: ObjectIdentifier(self)) { finish,receive in
      let subscription = self.events.eraseToAnyPublisher().observe(finish,receive)
      if self.events.terminal==nil {receive(self.value)}
      return subscription
    }
  }
}

protocol DynamicProperty { mutating func update() }
extension DynamicProperty { mutating func update() {} }

typealias ObservableObjectPublisher = PassthroughSubject<Void,Never>
private final class ObjectPublisher {
  weak var owner: AnyObject?
  let publisher = ObservableObjectPublisher()
  init(_ owner: AnyObject) { self.owner = owner }
}
private var objectPublishers: [ObjectIdentifier:ObjectPublisher] = [:]
extension ObservableObject {
  var objectWillChange: ObservableObjectPublisher {
    let key = ObjectIdentifier(self)
    if let current = objectPublishers[key], current.owner === self { return current.publisher }
    if objectPublishers.count >= 256 {
      objectPublishers = objectPublishers.filter { $0.value.owner != nil }
    }
    let value = ObjectPublisher(self)
    objectPublishers[key] = value
    return value.publisher
  }
}

@propertyWrapper struct Published<Value> {
  fileprivate final class Storage {
    let subject:CurrentValueSubject<Value,Never>
    var subscriptions=[UInt64:AnyCancellable]()
    var nextID:UInt64=0
    weak var owner:(any ObservableObject)?
    init(_ initial:Value){subject=CurrentValueSubject(initial)}
    func send(_ value:Value) {
      owner?.objectWillChange.send()
      subject.send(value)
    }
  }
  struct Publisher:PocketSource {
    typealias Output=Value
    typealias Failure=Never
    fileprivate let storage:Storage
    func eraseToAnyPublisher()->AnyPublisher<Value,Never>{
      storage.subject.eraseToAnyPublisher()
    }
  }
  private let storage:Storage
  var wrappedValue: Value {
    get { PublishedActivity.reads &+= 1; return storage.subject.value }
    nonmutating set { storage.send(newValue) }
  }
  var projectedValue:Publisher {
    get {Publisher(storage:storage)}
    nonmutating set {}
  }
  init(wrappedValue: Value) {
    PublishedActivity.created &+= 1
    storage = Storage(wrappedValue)
  }
  static subscript<Owner:AnyObject>(
    _enclosingInstance instance:Owner, projected key:ReferenceWritableKeyPath<Owner,Publisher>,
    storage storageKey:ReferenceWritableKeyPath<Owner,Self>
  )->Publisher {
    get {
      let publisher=instance[keyPath:storageKey].projectedValue
      publisher.storage.owner=instance as? any ObservableObject
      return publisher
    }
    set {}
  }
  static subscript<Owner: AnyObject>(
    _enclosingInstance instance: Owner, wrapped key: ReferenceWritableKeyPath<Owner,Value>,
    storage storageKey: ReferenceWritableKeyPath<Owner,Self>
  ) -> Value {
    get { instance[keyPath:storageKey].wrappedValue }
    set {
      let current=instance[keyPath:storageKey]
      current.storage.owner=instance as? any ObservableObject
      current.wrappedValue = newValue
    }
  }
}

@dynamicMemberLookup @propertyWrapper struct Bindable<Model: AnyObject> {
  var wrappedValue: Model
  init(wrappedValue: Model) { self.wrappedValue = wrappedValue }
  init(_ value: Model) { self.wrappedValue = value }
  var projectedValue: Self { self }
  subscript<T>(dynamicMember key: ReferenceWritableKeyPath<Model, T>) -> Binding<T> {
    Binding(get: { wrappedValue[keyPath: key] }, set: { wrappedValue[keyPath: key] = $0 })
  }
}

private final class ViewSubscription<Value> {
  var delivery: ((Value) -> Void)?
  var token: AnyCancellable?
  var source: AnyHashable?
}
private struct Receiving<Value>: Primitive {
  let content: any View
  let publisher: AnyPublisher<Value, Never>
  let action: (Value) -> Void
  func emit(_ parent: UInt32, _ key: UInt64) {
    if visibleBranch {
      let state = retainObject(key) { ViewSubscription<Value>() }
      let dismissal = environmentValues.dismiss
      state.delivery = { value in withDismissal(dismissal) { action(value) } }
      if state.source != publisher.source {
        state.source = publisher.source
        state.token?.cancel()
        // A current-value subject can deliver immediately. Subscribe after
        // this pass, when state and the rest of the view are attached.
        afterRendering { [weak state] in
          guard let state else { return }
          state.token = publisher.sink { [weak state] in state?.delivery?($0) }
        }
      }
    }
    content.emit(parent, path(key,1))
  }
}
extension View {
  func onReceive<P: Publisher>(_ publisher: P, perform action: @escaping (P.Output) -> Void)
    -> some View where P.Failure == Never
  {
    Receiving(content:self, publisher:publisher.eraseToAnyPublisher(),action:action)
  }
}
struct Just<Output>:PocketSource {
  let output:Output
  init(_ output:Output){self.output=output}
  func eraseToAnyPublisher()->AnyPublisher<Output,Never> {
    AnyPublisher(source:(output as? AnyHashable) ?? AnyHashable(ObjectIdentifier(Output.self))) { finish,receive in
      receive(output)
      finish(.finished)
      return AnyCancellable {}
    }
  }
}
struct Empty<Output,Failure:Error>:PocketSource {
  let completeImmediately:Bool
  init(completeImmediately:Bool=true){self.completeImmediately=completeImmediately}
  func eraseToAnyPublisher()->AnyPublisher<Output,Failure>{
    AnyPublisher(source:ObjectIdentifier(Self.self)){finish,_ in
      if completeImmediately {finish(.finished)}
      return AnyCancellable{}
    }
  }
}
extension Publisher where Failure==Never {
  // Hold the subscription for the lifetime of the property. Keep the
  // callback weak so an assignment alone cannot keep the model alive.
  func assign(to publisher:inout Published<Output>.Publisher){
    let storage=publisher.storage
    storage.nextID &+= 1
    let key=storage.nextID
    var finished=false
    let subscription=sink(receiveCompletion:{[weak storage] _ in
      finished=true
      storage?.subscriptions.removeValue(forKey:key)
    },receiveValue:{[weak storage] value in storage?.send(value)})
    if !finished {storage.subscriptions[key]=subscription}
  }
  func scan<Result>(_ initial:Result, _ combine:@escaping (Result,Output)->Result)->AnyPublisher<Result,Never>{
    let base=eraseToAnyPublisher()
    return AnyPublisher<Result,Never>(source:base.source){receive in
      var current=initial
      return base.subscribe {value in
        current=combine(current,value)
        receive(current)
      }
    }
  }
}
