// Swift 6.3's WASI runtime has no platform event loop. Its executor SPI lets
// us use real Swift Tasks, actors and cancellation on the existing UI Worker.
// No semaphore waits or worker polling. This is linked only for async apps.
@_spi(ExperimentalCustomExecutors) @_spi(ExperimentalScheduling) import _Concurrency

private protocol WorkerQueue: SchedulingExecutor {
  func push(_ job: UnownedJob, after: Double)
}
extension WorkerQueue {
  func enqueue(_ job: consuming ExecutorJob) { push(UnownedJob(job), after: 0) }
  func enqueue<C: Clock>(
    _ job: consuming ExecutorJob, after delay: C.Duration, tolerance: C.Duration?, clock: C
  ) {
    // ContinuousClock and SuspendingClock both use Swift.Duration.
    // Other clock implementations own their sleep semantics.
    guard let duration = delay as? Duration else {
      let deferred = UnownedJob(job)
      Task {
        try? await clock.sleep(until: clock.now.advanced(by: delay), tolerance: tolerance)
        self.push(deferred, after: 0)
      }
      return
    }
    let parts = duration.components
    push(UnownedJob(job), after: Double(parts.seconds) + Double(parts.attoseconds) * 1e-18)
  }
  func enqueue<C: Clock>(
    _ job: consuming ExecutorJob, at instant: C.Instant, tolerance: C.Duration?, clock: C
  ) {
    enqueue(job, after: clock.now.duration(to: instant), tolerance: tolerance, clock: clock)
  }
}
private final class BrowserUIQueue: MainExecutor, WorkerQueue {
  var isMainExecutor: Bool { true }
  // The embedding Worker is the run loop and the sole thread.
  func run() throws {}
  func stop() {}
  func checkIsolated() {}
  func push(_ job: UnownedJob, after delay: Double) {
    enqueueBrowserJob(after: delay) { job.runSynchronously(on: self.asUnownedSerialExecutor()) }
  }
}
private final class BrowserTaskQueue: TaskExecutor, WorkerQueue {
  func push(_ job: UnownedJob, after delay: Double) {
    enqueueBrowserJob(after: delay) { job.runSynchronously(on: self.asUnownedTaskExecutor()) }
  }
}
private enum WorkerExecutors: ExecutorFactory {
  static let mainExecutor: any MainExecutor = BrowserUIQueue()
  static let defaultExecutor: any TaskExecutor = BrowserTaskQueue()
}
func installWorkerExecutors() {
  _createExecutors(factory: WorkerExecutors.self)
}

private final class ViewJob {
  var task: Task<Void, Never>?
  func replace(_ priority: TaskPriority, _ action: @escaping () async -> Void) {
    task?.cancel()
    task = Task(priority: priority) {
      guard !Task.isCancelled else { return }
      await action()
    }
  }
  func stop() {
    task?.cancel()
    task = nil
  }
  deinit { stop() }
}
private struct AsyncView<ID: Equatable>: Primitive {
  let content: any View
  let id: ID
  let priority: TaskPriority
  let action: () async -> Void
  func emit(_ parent: UInt32, _ key: UInt64) {
    let state = retainObject(key) { ViewJob() }
    content.onAppear { state.replace(priority, action) }
      .onDisappear { state.stop() }
      .onChange(of: id) { _, _ in
        if state.task != nil { state.replace(priority, action) }
      }.emit(parent, path(key, 1))
  }
}
struct RefreshAction {
  fileprivate let action: () async -> Void
  func callAsFunction() async { await action() }
}
private enum RefreshKey: EnvironmentKey {
  static var defaultValue: RefreshAction? { nil }
}
extension EnvironmentValues {
  var refresh: RefreshAction? {
    get { self[RefreshKey.self] }
    set { self[RefreshKey.self] = newValue }
  }
}
private struct Refreshable: Primitive {
  let content: any View
  let action: () async -> Void
  func emit(_ parent: UInt32, _ key: UInt64) {
    let state = retainObject(key) { ViewJob() }
    let child = content.environment(\.refresh, RefreshAction(action: action)).onDisappear { state.stop() }
    PocketElement(.effect, state.task == nil ? "refresh ready" : "refresh busy", child) { _ in
      guard state.task == nil else { return }
      state.replace(.userInitiated) { [weak state] in
        await action()
        if !Task.isCancelled {state?.task=nil}
      }
    }.emit(parent,path(key,1))
  }
}
extension View {
  func refreshable(@_inheritActorContext action: @escaping @Sendable () async -> Void) -> some View {
    Refreshable(content: self, action: action)
  }
  func task(
    priority: TaskPriority = .userInitiated,
    @_inheritActorContext _ action: @escaping @Sendable () async -> Void
  ) -> some View {
    AsyncView(content: self, id: false, priority: priority, action: action)
  }
  func task<ID: Equatable>(
    id: ID, priority: TaskPriority = .userInitiated,
    @_inheritActorContext _ action: @escaping @Sendable () async -> Void
  ) -> some View {
    AsyncView(content: self, id: id, priority: priority, action: action)
  }
}
