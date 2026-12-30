#sourceLocation(file:"PocketSwift+CloudSync.swift",line:1)
// CKContainer reports no iCloud account in a browser. Keep locally pending
// operations queryable, but never report a successful round trip to iCloud.
protocol CKSyncEngineDelegate:AnyObject {
  func handleEvent(_ event:CKSyncEngine.Event,syncEngine:CKSyncEngine) async
  func nextRecordZoneChangeBatch(_ context:CKSyncEngine.SendChangesContext,
      syncEngine:CKSyncEngine) async -> CKSyncEngine.RecordZoneChangeBatch?
}
final class CKSyncEngine {
  enum PendingRecordZoneChange:Hashable,Sendable {
    case saveRecord(CKRecord.ID),deleteRecord(CKRecord.ID)
  }
  final class State {
    struct Serialization:Codable,Sendable{}
    private(set) var pendingRecordZoneChanges:[PendingRecordZoneChange]=[]
    func add(pendingRecordZoneChanges changes:[PendingRecordZoneChange]){
      var seen=Set(pendingRecordZoneChanges)
      for change in changes where seen.insert(change).inserted{pendingRecordZoneChanges.append(change)}
    }
    func remove(pendingRecordZoneChanges changes:[PendingRecordZoneChange]){
      let removing=Set(changes)
      pendingRecordZoneChanges.removeAll{removing.contains($0)}
    }
    var hasPendingUntrackedChanges=false
  }
  struct Configuration {
    let database:CKDatabase
    var stateSerialization:State.Serialization?
    let delegate:any CKSyncEngineDelegate
    var automaticallySync=true
    var subscriptionID:String?
  }
  struct FetchChangesOptions {
    enum Scope {
      case all,zoneIDs(Set<CKRecordZone.ID>),allExcluding(Set<CKRecordZone.ID>)
      func contains(_ id:CKRecordZone.ID)->Bool{
        switch self{
        case .all:return true
        case .zoneIDs(let zones):return zones.contains(id)
        case .allExcluding(let zones):return !zones.contains(id)
        }
      }
    }
    var scope:Scope = .all
  }
  struct SendChangesOptions {
    enum Scope {
      case all,zoneIDs(Set<CKRecordZone.ID>),recordIDs(Set<CKRecord.ID>),allExcluding(Set<CKRecordZone.ID>)
      func contains(_ id:CKRecord.ID)->Bool{
        switch self{
        case .all:return true
        case .zoneIDs(let zones):return zones.contains(id.zoneID)
        case .recordIDs(let ids):return ids.contains(id)
        case .allExcluding(let zones):return !zones.contains(id.zoneID)
        }
      }
    }
    var scope:Scope = .all
  }
  struct SendChangesContext {let options:SendChangesOptions}
  struct RecordZoneChangeBatch {
    var recordsToSave:[CKRecord]=[]
    var recordIDsToDelete:[CKRecord.ID]=[]
    var atomicByZone=false
    init(recordsToSave:[CKRecord]=[],recordIDsToDelete:[CKRecord.ID]=[],atomicByZone:Bool=false){
      self.recordsToSave=recordsToSave;self.recordIDsToDelete=recordIDsToDelete;self.atomicByZone=atomicByZone
    }
    init?(pendingChanges:[PendingRecordZoneChange],recordProvider:(CKRecord.ID)async->CKRecord?)async{
      for change in pendingChanges{
        switch change{
        case .saveRecord(let id):
          if let record=await recordProvider(id){recordsToSave.append(record)}
        case .deleteRecord(let id):recordIDsToDelete.append(id)
        }
      }
      if recordsToSave.isEmpty && recordIDsToDelete.isEmpty{return nil}
    }
  }
  enum Event {
    struct StateUpdate {let stateSerialization:State.Serialization}
    struct AccountChange {
      enum ChangeType {
        case signIn(currentUser:CKRecord.ID),signOut(previousUser:CKRecord.ID)
        case switchAccounts(previousUser:CKRecord.ID,currentUser:CKRecord.ID)
      }
      let changeType:ChangeType
    }
    struct FetchedRecordZoneChanges {
      struct Modification{let record:CKRecord}
      struct Deletion{let recordID:CKRecord.ID;let recordType:String}
      let modifications:[Modification]
      let deletions:[Deletion]
    }
    struct SentRecordZoneChanges {
      struct FailedRecordSave{let record:CKRecord;let error:CKError}
      let savedRecords:[CKRecord]
      let deletedRecordIDs:[CKRecord.ID]
      let failedRecordSaves:[FailedRecordSave]
      let failedRecordDeletes:[CKRecord.ID:CKError]
    }
    struct FetchedDatabaseChanges {
      struct Modification{let zone:CKRecordZone}
      struct Deletion{let zoneID:CKRecordZone.ID}
      let modifications:[Modification]
      let deletions:[Deletion]
    }
    struct SentDatabaseChanges {
      struct FailedZoneSave{let zone:CKRecordZone;let error:CKError}
      let savedZones:[CKRecordZone]
      let deletedZoneIDs:[CKRecordZone.ID]
      let failedZoneSaves:[FailedZoneSave]
      let failedZoneDeletes:[CKRecordZone.ID:CKError]
    }
    struct DidFetchRecordZoneChanges{let zoneID:CKRecordZone.ID;let error:CKError?}
    struct WillFetchRecordZoneChanges{let zoneID:CKRecordZone.ID}
    case stateUpdate(StateUpdate),accountChange(AccountChange)
    case fetchedRecordZoneChanges(FetchedRecordZoneChanges),sentRecordZoneChanges(SentRecordZoneChanges)
    case fetchedDatabaseChanges(FetchedDatabaseChanges),sentDatabaseChanges(SentDatabaseChanges)
    case willFetchRecordZoneChanges(WillFetchRecordZoneChanges),didFetchRecordZoneChanges(DidFetchRecordZoneChanges)
    case willFetchChanges,didFetchChanges,willSendChanges,didSendChanges
  }
  let state=State()
  let database:CKDatabase
  init(_ configuration:Configuration){database=configuration.database}
  func fetchChanges(_ options:FetchChangesOptions = .init()) async throws{throw CKError(.notAuthenticated)}
  func sendChanges(_ options:SendChangesOptions = .init()) async throws{throw CKError(.notAuthenticated)}
  func cancelOperations()async{}
}
