#sourceLocation(file:"PocketSwift+CloudKit.swift",line:1)
// A preview has no iCloud account, token, or remote database. Keep record
// construction local and drive the application's own signed-out path.
// Every remote operation completes with an error, including callback APIs.
enum CKAccountStatus:Int,Sendable {
  case couldNotDetermine,available,restricted,noAccount,temporarilyUnavailable
}
struct CKError:LocalizedError,Sendable {
  enum Code:Int,Sendable {
    case internalError=1,partialFailure=2,networkUnavailable=3,networkFailure=4,badContainer=5
    case serviceUnavailable=6,requestRateLimited=7,missingEntitlement=8,notAuthenticated=9,permissionFailure=10
    case unknownItem=11,invalidArguments=12,serverRecordChanged=14,operationCancelled=20,quotaExceeded=25
    case changeTokenExpired=21,batchRequestFailed=22,zoneBusy=23,zoneNotFound=26,userDeletedZone=28
    case serverResponseLost=34,accountTemporarilyUnavailable=36
  }
  let code:Code
  init(_ code:Code){self.code=code}
  var retryAfterSeconds:Double?{nil}
  var partialErrorsByItemID:[AnyHashable:Error]?{nil}
  var serverRecord:CKRecord?{nil}
  var errorDescription:String?{
    code == .notAuthenticated ? "No iCloud account is available in this preview.":"CloudKit error \(code.rawValue)"
  }
}
let CKCurrentUserDefaultName="__defaultOwner__"
let CKRecordNameZoneWideShare="cloudkit.zoneshare"
typealias CKRecordValue=Any
struct CKRecordZone {
  struct ID:Hashable,Sendable {
    let zoneName,ownerName:String
    init(zoneName:String,ownerName:String=CKCurrentUserDefaultName){
      self.zoneName=zoneName;self.ownerName=ownerName
    }
  }
  let zoneID:ID
  init(zoneID:ID){self.zoneID=zoneID}
  init(zoneName:String){self.init(zoneID:ID(zoneName:zoneName,ownerName:CKCurrentUserDefaultName))}
  static func `default`()->Self{Self(zoneName:"_defaultZone")}
}
struct CKAsset {
  let fileURL:URL?
  init(fileURL:URL){self.fileURL=fileURL}
}
class CKRecord {
  struct ID:Hashable,Sendable {
    let recordName:String
    let zoneID:CKRecordZone.ID
    init(recordName:String,zoneID:CKRecordZone.ID = CKRecordZone.default().zoneID){
      self.recordName=recordName;self.zoneID=zoneID
    }
  }
  struct Reference {
    enum Action{case none,deleteSelf}
    let recordID:ID
    let action:Action
  }
  let recordType:String
  let recordID:ID
  private(set) var creationDate:Date?
  private(set) var modificationDate:Date?
  private(set) var creatorUserRecordID:ID?
  private(set) var recordChangeTag:String?
  var parent:Reference?
  private var fields=[String:CKRecordValue]()
  init(recordType:String,recordID:ID=ID(recordName:UUID().uuidString)){
    self.recordType=recordType;self.recordID=recordID
  }
  // Local records can round-trip their identity. A preview never fabricates
  // a server creation date, change tag or user ID for a saved record.
  convenience init?(coder:NSCoder){
    func read(_ key:String)->String?{
      guard coder.containsValue(forKey:key) else{return nil}
      return coder.decodeObject(of:NSString.self,forKey:key) as String?
    }
    guard let type=read("ps.type"),let name=read("ps.name"),let zone=read("ps.zone"),
          let owner=read("ps.owner") else{return nil}
    self.init(recordType:type,recordID:.init(recordName:name,zoneID:.init(zoneName:zone,ownerName:owner)))
  }
  func encodeSystemFields(with coder:NSCoder){
    coder.encode(recordType as NSString,forKey:"ps.type")
    coder.encode(recordID.recordName as NSString,forKey:"ps.name")
    coder.encode(recordID.zoneID.zoneName as NSString,forKey:"ps.zone")
    coder.encode(recordID.zoneID.ownerName as NSString,forKey:"ps.owner")
  }
  subscript(_ key:String)->CKRecordValue?{
    get{fields[key]}
    set{fields[key]=newValue}
  }
  func allKeys()->[String]{Array(fields.keys)}
}
final class CKShare:CKRecord {
  enum SystemFieldKey {
    static let title="cloudkit.title",shareType="cloudkit.shareType",thumbnailImageData="cloudkit.thumbnailImageData"
  }
  enum ParticipantPermission{case unknown,none,readOnly,readWrite}
  enum ParticipantRole{case unknown,owner,privateUser,publicUser,administrator}
  enum ParticipantAcceptanceStatus{case unknown,pending,accepted,removed}
  final class Participant {
    typealias ID=String
    let participantID=UUID().uuidString
    var role:ParticipantRole = .privateUser
    var permission:ParticipantPermission = .none
    var acceptanceStatus:ParticipantAcceptanceStatus = .pending
    struct Identity{var userRecordID:CKRecord.ID?}
    let userIdentity=Identity()
    static func oneTimeURLParticipant()->Participant{Participant()}
  }
  struct Metadata:Hashable {
    let hierarchicalRootRecordID:CKRecord.ID?
    let participantStatus:ParticipantAcceptanceStatus
  }
  var publicPermission:ParticipantPermission = .none
  private(set) var participants=[Participant]()
  var url:URL?{nil}
  init(recordZoneID:CKRecordZone.ID){
    super.init(recordType:"cloudkit.share",recordID:ID(recordName:CKRecordNameZoneWideShare,zoneID:recordZoneID))
  }
  init(rootRecord:CKRecord){
    super.init(recordType:"cloudkit.share",recordID:ID(recordName:UUID().uuidString,zoneID:rootRecord.recordID.zoneID))
  }
  func addParticipant(_ participant:Participant){
    if !participants.contains(where:{$0 === participant}){participants.append(participant)}
  }
  func removeParticipant(_ participant:Participant){participants.removeAll{$0 === participant}}
  func oneTimeURL(for participant:Participant.ID)->URL?{nil}
}
struct CKQuery {
  let recordType:String
  let predicate:Any
}
enum CKQueryOperation{struct Cursor{}}
struct CKServerChangeToken{}
final class CKFetchRecordZoneChangesOperation {
  final class ZoneConfiguration {
    var previousServerChangeToken:CKServerChangeToken?
  }
  typealias Page=(serverChangeToken:CKServerChangeToken,clientChangeTokenData:Data?,moreComing:Bool)
  let recordZoneIDs:[CKRecordZone.ID]
  var fetchAllChanges=true
  var recordWasChangedBlock:((CKRecord.ID,Result<CKRecord,Error>)->Void)?
  var recordZoneFetchResultBlock:((CKRecordZone.ID,Result<Page,Error>)->Void)?
  var fetchRecordZoneChangesResultBlock:((Result<Void,Error>)->Void)?
  init(recordZoneIDs:[CKRecordZone.ID],configurationsByRecordZoneID:[CKRecordZone.ID:ZoneConfiguration]?=nil){
    self.recordZoneIDs=recordZoneIDs
  }
}
enum CKModifyRecordsOperation {
  enum RecordSavePolicy {case ifServerRecordUnchanged,changedKeys,allKeys}
}
final class CKDatabase {
  enum Scope:Int{case `public`=1,`private`=2,shared=3}
  let databaseScope:Scope
  init(scope:Scope){databaseScope=scope}
  typealias RecordResults=[CKRecord.ID:Result<CKRecord,Error>]
  @discardableResult func save(_ zone:CKRecordZone)async throws->CKRecordZone{throw CKError(.notAuthenticated)}
  @discardableResult func save(_ record:CKRecord)async throws->CKRecord{throw CKError(.notAuthenticated)}
  func record(for id:CKRecord.ID)async throws->CKRecord{throw CKError(.notAuthenticated)}
  func recordZone(for id:CKRecordZone.ID)async throws->CKRecordZone{throw CKError(.notAuthenticated)}
  func records(for ids:[CKRecord.ID],desiredKeys:[String]?=nil)async throws->RecordResults{throw CKError(.notAuthenticated)}
  @discardableResult func deleteRecord(withID id:CKRecord.ID)async throws->CKRecord.ID{throw CKError(.notAuthenticated)}
  func allRecordZones()async throws->[CKRecordZone]{throw CKError(.notAuthenticated)}
  @discardableResult func modifyRecords(saving:[CKRecord],deleting:[CKRecord.ID],
    savePolicy:CKModifyRecordsOperation.RecordSavePolicy = .ifServerRecordUnchanged,atomically:Bool=true)
    async throws->(saveResults:RecordResults,deleteResults:[CKRecord.ID:Result<Void,Error>]){
    throw CKError(.notAuthenticated)
  }
  func records(matching query:CKQuery,inZoneWith zoneID:CKRecordZone.ID?=nil,desiredKeys:[String]?=nil,
    resultsLimit:Int=100)async throws->(matchResults:[(CKRecord.ID,Result<CKRecord,Error>)],queryCursor:CKQueryOperation.Cursor?){
    throw CKError(.notAuthenticated)
  }
  func add(_ operation:CKFetchRecordZoneChangesOperation){
    DispatchQueue.main.async {
      let error=CKError(.notAuthenticated)
      for zone in operation.recordZoneIDs {operation.recordZoneFetchResultBlock?(zone,.failure(error))}
      operation.fetchRecordZoneChangesResultBlock?(.failure(error))
    }
  }
}
final class CKContainer {
  private static let primary=CKContainer(identifier:"")
  static func `default`()->CKContainer{primary}
  let privateCloudDatabase=CKDatabase(scope:.private)
  let sharedCloudDatabase=CKDatabase(scope:.shared)
  let publicCloudDatabase=CKDatabase(scope:.public)
  let containerIdentifier:String?
  init(identifier:String){containerIdentifier=identifier.isEmpty ? nil:identifier}
  func accountStatus()async throws->CKAccountStatus{.noAccount}
  func accountStatus(completionHandler:@escaping (CKAccountStatus,Error?)->Void){
    DispatchQueue.main.async{completionHandler(.noAccount,nil)}
  }
  func userRecordID()async throws->CKRecord.ID{throw CKError(.notAuthenticated)}
  func accept(_ metadata:CKShare.Metadata)async throws->CKShare{throw CKError(.notAuthenticated)}
  func accept(_ metadata:[CKShare.Metadata])async throws->[CKShare.Metadata:Result<CKShare,Error>]{
    throw CKError(.notAuthenticated)
  }
  func accept(_ metadata:CKShare.Metadata,completionHandler:@escaping (CKShare?,Error?)->Void){
    DispatchQueue.main.async{completionHandler(nil,CKError(.notAuthenticated))}
  }
}
final class UICloudSharingController:UIViewController {}
