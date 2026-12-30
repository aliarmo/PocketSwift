#sourceLocation(file:"PocketSwift+HealthKit.swift",line:1)
// Optional integrations can take their normal "Health data unavailable"
// path. No system store, authorization, synthetic records or permissions.
enum HKError: Swift.Error { case errorHealthDataUnavailable }
enum HKAuthorizationStatus { case notDetermined, sharingDenied, sharingAuthorized }
enum HKUpdateFrequency { case immediate, hourly, daily, weekly }
enum HKCategoryTypeIdentifier:String { case sleepAnalysis }
enum HKCategoryValueSleepAnalysis:Int { case inBed=0, asleepUnspecified, awake, asleepCore, asleepDeep, asleepREM }
enum HKQuantityTypeIdentifier: String {
  case stepCount, activeEnergyBurned, distanceWalkingRunning, heartRate, bodyMass, dietaryWater
}
class HKObjectType: Hashable {
  let identifier: String
  fileprivate init(_ id: String) { identifier = id }
  static func == (lhs: HKObjectType, rhs: HKObjectType) -> Bool { lhs.identifier == rhs.identifier }
  func hash(into hasher: inout Hasher) { hasher.combine(identifier) }
  static func workoutType() -> HKWorkoutType { HKWorkoutType("workout") }
  static func categoryType(forIdentifier id:HKCategoryTypeIdentifier)->HKCategoryType? {
    HKCategoryType(id.rawValue)
  }
  static func quantityType(forIdentifier id: HKQuantityTypeIdentifier) -> HKQuantityType? {
    HKQuantityType(id)
  }
}
class HKSampleType: HKObjectType {}
final class HKWorkoutType: HKSampleType {}
final class HKCategoryType:HKSampleType {}
final class HKQuantityType: HKSampleType {
  init(_ id: HKQuantityTypeIdentifier) { super.init(id.rawValue) }
}
struct HKUnit: Equatable {
  private let name: String
  static func liter()->Self{Self(name:"L")}
  static func fluidOunceUS()->Self{Self(name:"fl_oz_us")}
  fileprivate var liters:Double?{
    switch name{
    case "L":return 1
    case "fl_oz_us":return 0.0295735295625
    default:return nil
    }
  }
  static func kilocalorie() -> Self { Self(name: "kcal") }
  static func count() -> Self { Self(name: "count") }
}
struct HKQuantity {
  let unit: HKUnit
  let doubleValue: Double
  func doubleValue(for unit: HKUnit) -> Double {
    if self.unit==unit{return doubleValue}
    guard let source=self.unit.liters,let destination=unit.liters else{return .nan}
    return doubleValue*source/destination
  }
}
struct HKSource {
  let name:String
  let bundleIdentifier:String
}
struct HKSourceRevision {
  let source:HKSource
  let productType:String?
}
class HKSample {
  let startDate:Date
  let endDate:Date
  let sourceRevision=HKSourceRevision(source:HKSource(name:"Preview",bundleIdentifier:"local.preview"),productType:nil)
  init(start:Date,end:Date){startDate=start;endDate=end}
}
final class HKCategorySample:HKSample {
  let value:Int
  let categoryType:HKCategoryType
  init(type:HKCategoryType,value:Int,start:Date,end:Date){
    categoryType=type
    self.value=value
    super.init(start:start,end:end)
  }
}
final class HKQuantitySample: HKSample {
  let quantity: HKQuantity
  init(type: HKQuantityType, quantity: HKQuantity, start: Date, end: Date) {
    self.quantity = quantity
    super.init(start:start,end:end)
  }
}
enum HKWorkoutActivityType { case functionalStrengthTraining, traditionalStrengthTraining, walking, running, cycling, other }
final class HKWorkout: HKSample {
  let workoutActivityType: HKWorkoutActivityType
  init(activityType: HKWorkoutActivityType, start: Date, end: Date) {
    workoutActivityType = activityType
    super.init(start:start,end:end)
  }
}
struct HKQueryOptions: OptionSet {
  let rawValue: Int
  static let strictStartDate = Self(rawValue: 1)
  static let strictEndDate = Self(rawValue: 2)
}
class HKQuery {
  static func predicateForSamples(
    withStart start: Date?, end: Date?, options: HKQueryOptions = []
  ) -> NSPredicate { NSPredicate(value: false) }
}
struct HKStatisticsOptions: OptionSet {
  let rawValue: Int
  static let cumulativeSum = Self(rawValue: 1)
}
struct HKStatistics {
  let startDate:Date
  let endDate:Date
  func sumQuantity() -> HKQuantity? { nil }
}
struct HKSamplePredicate<Sample:HKSample> {
  fileprivate let type:HKSampleType
  fileprivate let predicate:NSPredicate?
  static func quantitySample(type:HKQuantityType,predicate:NSPredicate?=nil)->Self where Sample==HKQuantitySample{
    Self(type:type,predicate:predicate)
  }
}
struct HKStatisticsCollection {
  fileprivate let values:[HKStatistics]
  func statistics()->[HKStatistics]{values}
}
struct HKStatisticsCollectionQueryDescriptor {
  let predicate:HKSamplePredicate<HKQuantitySample>
  let options:HKStatisticsOptions
  let anchorDate:Date
  let intervalComponents:DateComponents
  // Preserve the same unavailable-store error as the callback queries.
  func result(for store:HKHealthStore) async throws->HKStatisticsCollection {
    throw HKError.errorHealthDataUnavailable
  }
}
final class HKStatisticsQuery: HKQuery {
  fileprivate let completion: (HKStatisticsQuery, HKStatistics?, Swift.Error?) -> Void
  init(quantityType: HKQuantityType, quantitySamplePredicate: NSPredicate?, options: HKStatisticsOptions,
    completionHandler: @escaping (HKStatisticsQuery, HKStatistics?, Swift.Error?) -> Void
  ) {
    completion = completionHandler
  }
}
let HKObjectQueryNoLimit=0
final class HKSampleQuery:HKQuery {
  fileprivate let results:(HKSampleQuery,[HKSample]?,Swift.Error?)->Void
  init(sampleType:HKSampleType,predicate:NSPredicate?,limit:Int,sortDescriptors:[NSSortDescriptor]?,
       resultsHandler:@escaping(HKSampleQuery,[HKSample]?,Swift.Error?)->Void){
    results=resultsHandler
  }
}
typealias HKObserverQueryCompletionHandler=()->Void
final class HKObserverQuery:HKQuery {
  fileprivate let changed:(HKObserverQuery,@escaping HKObserverQueryCompletionHandler,Swift.Error?)->Void
  init(sampleType:HKSampleType,predicate:NSPredicate?,
       updateHandler:@escaping(HKObserverQuery,@escaping HKObserverQueryCompletionHandler,Swift.Error?)->Void){
    changed=updateHandler
  }
}
final class HKHealthStore {
  static func isHealthDataAvailable() -> Bool { false }
  func authorizationStatus(for type: HKObjectType) -> HKAuthorizationStatus { .notDetermined }
  func requestAuthorization(toShare: Set<HKSampleType>?, read: Set<HKObjectType>?) async throws {
    throw HKError.errorHealthDataUnavailable
  }
  func requestAuthorization(toShare: Set<HKSampleType>?, read: Set<HKObjectType>?,
    completion: @escaping (Bool, Swift.Error?) -> Void
  ) { completion(false, HKError.errorHealthDataUnavailable) }
  func save(_ sample: HKSample) async throws { throw HKError.errorHealthDataUnavailable }
  func enableBackgroundDelivery(for type:HKObjectType,frequency:HKUpdateFrequency) async throws{
    throw HKError.errorHealthDataUnavailable
  }
  func disableBackgroundDelivery(for type:HKObjectType) async throws{throw HKError.errorHealthDataUnavailable}
  func stop(_ query:HKQuery){}
  func execute(_ query: HKQuery) {
    if let stats = query as? HKStatisticsQuery {
      stats.completion(stats, nil, HKError.errorHealthDataUnavailable)
    }else if let samples=query as? HKSampleQuery{
      samples.results(samples,nil,HKError.errorHealthDataUnavailable)
    }else if let observer=query as? HKObserverQuery{
      observer.changed(observer,{},HKError.errorHealthDataUnavailable)
    }
  }
}
