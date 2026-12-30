// Host-only syntax pass over temporary WASI source files. Use the parser
// already shipped with swiftc, never a macro plugin from a user project.
import Foundation
import SwiftParser
import SwiftSyntax

struct Edit {
  let bytes: Range<Int>
  let replacement: String
}

private func attributes(_ list:AttributeListSyntax)->[AttributeSyntax]{
  list.compactMap{$0.as(AttributeSyntax.self)}
}
private func modelAttribute(_ type:ClassDeclSyntax)->AttributeSyntax?{
  attributes(type.attributes).first{["Model","SwiftData.Model"].contains($0.attributeName.trimmedDescription)}
}

// Discover models across files before rewriting any one declaration. Inverse
// paths may be spelled on either end and may point back at the same class.
struct Field:Hashable {
  let model:String
  let name:String
}
// Keep classes in different VersionedSchema namespaces independent. Two
// versions often use the same entity name with different relationship graphs.
private func modelName(_ type:ClassDeclSyntax) -> String {
  var components=[type.name.text]
  var ancestor=type.parent
  while let scope=ancestor {
    if let name=scope.as(EnumDeclSyntax.self)?.name.text ??
      scope.as(StructDeclSyntax.self)?.name.text ?? scope.as(ClassDeclSyntax.self)?.name.text {
      components.append(name)
    }
    ancestor=scope.parent
  }
  return components.reversed().joined(separator:".")
}
struct FieldInfo {
  let destination:String
  let many,optional,cascade,explicit:Bool
  let inverse:Field?
  init(_ decl:VariableDeclSyntax,_ binding:PatternBindingSyntax){
    let attr=attributes(decl.attributes).first{["Relationship","SwiftData.Relationship"].contains($0.attributeName.trimmedDescription)}
    explicit=attr != nil
    let args=attr?.arguments?.as(LabeledExprListSyntax.self)
    cascade=args?.contains(where:{($0.label==nil || $0.label?.text=="deleteRule") && $0.expression.trimmedDescription==".cascade"})==true
    if let path=args?.first(where:{$0.label?.text=="inverse"})?.expression.as(KeyPathExprSyntax.self),
       let model=path.root?.as(IdentifierTypeSyntax.self)?.name.text,path.components.count==1,
       let property=path.components.first?.component.as(KeyPathPropertyComponentSyntax.self) {
      inverse=Field(model:model,name:property.declName.baseName.text)
    }else{inverse=nil}
    let type=binding.typeAnnotation?.type.trimmedDescription ??
      binding.initializer?.value.as(FunctionCallExprSyntax.self)?.calledExpression.trimmedDescription ?? ""
    var spelling=type.filter{!$0.isWhitespace}
    optional=spelling.last=="?"
    if optional{spelling.removeLast()}
    many=(spelling.first=="[" && spelling.last=="]") || (spelling.hasPrefix("Array<") && spelling.last==">")
    if many {spelling=String(spelling.dropFirst(spelling.first=="[" ? 1:6).dropLast())}
    destination=spelling
  }
}
final class Catalog: SyntaxVisitor {
  var defaultControllers=false
  override func visit(_ node:GenericParameterSyntax)->SyntaxVisitorContinueKind{
    guard node.inheritedType?.trimmedDescription=="UIViewController",let declaration=node.parent?.parent?.parent else{return .visitChildren}
    let uses=DefaultConstruction(node.name.text)
    uses.walk(declaration)
    if uses.found {defaultControllers=true}
    return .visitChildren
  }
  // For memberwise initializers, preserve the word width expected by iOS
  // only for fields with concrete evidence that Int32 would lose data.
  var wideFields=[String:Set<String>]()
  override func visit(_ node:FunctionCallExprSyntax)->SyntaxVisitorContinueKind{
    guard checkWidth,let name=node.calledExpression.as(DeclReferenceExprSyntax.self)?.baseName.text,
      name.first?.isUppercase==true else{return .visitChildren}
    for item in node.arguments{
      guard let key=item.label?.text else{continue}
      let negative=item.expression.as(PrefixOperatorExprSyntax.self)
      guard negative==nil||negative?.operator.text=="-",
        let literal=(negative?.expression ?? item.expression).as(IntegerLiteralExprSyntax.self),
        let n=Int64((negative==nil ? "":"-")+literal.literal.text.replacingOccurrences(of:"_",with:"")),
        Int32(exactly:n)==nil else{continue}
      wideFields[name,default:[]].insert(key)
    }
    return .visitChildren
  }
  var models=Set<String>()
  var fields:[Field:FieldInfo]=[:]
  var inverses:[Field:Field]=[:]
  func resolve(_ type:String, from owner:String)->String {
    var scope=owner.split(separator:".").dropLast()
    while !scope.isEmpty {
      let scoped=scope.joined(separator:".")+"."+type
      if models.contains(scoped){return scoped}
      scope=scope.dropLast()
    }
    return type
  }
  func link(){
    for (field,info) in fields {
      if let inverse=info.inverse {
        let other=Field(model:resolve(inverse.model,from:field.model),name:inverse.name)
        inverses[field]=other
        inverses[other]=field
      }
    }
  }
  // Store only one direction as persistent identifiers. In a many-to-many
  // pair prefer the side that names its inverse, preserving its order.
  // Both files must make the same decision, regardless of visitor order.
  func projectedInverse(of key:Field,info:FieldInfo)->Field?{
    guard let peer=inverses[key] else{return nil}
    guard let reference=fields[peer],reference.many else{return peer}
    if (info.inverse != nil) != (reference.inverse != nil){
      return info.inverse == nil ? peer:nil
    }
    return (key.model,key.name) < (peer.model,peer.name) ? nil:peer
  }
  override func visit(_ node:ClassDeclSyntax)->SyntaxVisitorContinueKind{
    guard modelAttribute(node) != nil else{return .visitChildren}
    let model=modelName(node)
    models.insert(model)
    for item in node.memberBlock.members {
      guard let decl=item.decl.as(VariableDeclSyntax.self),decl.bindingSpecifier.text=="var",
        !decl.modifiers.contains(where:{["static","class"].contains($0.name.text)}),
        let binding=decl.bindings.first,binding.accessorBlock==nil,
        let name=binding.pattern.as(IdentifierPatternSyntax.self)?.identifier.text else{continue}
      let field=Field(model:model,name:name)
      fields[field]=FieldInfo(decl,binding)
    }
    return .visitChildren
  }
}
private final class DefaultConstruction:SyntaxVisitor{
  let parameter:String
  var found=false
  init(_ name:String){parameter=name;super.init(viewMode:.sourceAccurate)}
  override func visit(_ call:FunctionCallExprSyntax)->SyntaxVisitorContinueKind {
    if call.calledExpression.trimmedDescription==parameter && call.arguments.isEmpty{found=true}
    return found ? .skipChildren:.visitChildren
  }
}
// WASI has 32-bit collection indices. Isolate arithmetic whose result feeds
// an Int model property so we needn't change indices, progress counters,
// function parameters or explicitly fixed-width arithmetic. Only recognize
// local integer accumulators carried from one iteration to the next.
private struct IntegerRecurrence {
  let function:String
  let result:TypeSyntax
  let variables:[PatternBindingSyntax]

  init?(_ method:FunctionDeclSyntax) {
    guard let result=method.signature.returnClause?.type,result.trimmedDescription=="Int",
          let body=method.body,method.genericParameterClause==nil,
          let returned=body.statements.last?.item.as(ReturnStmtSyntax.self)?
            .expression?.as(DeclReferenceExprSyntax.self)?.baseName.text
      else{return nil}
    var locals=[String:PatternBindingSyntax]()
    var used=Set<String>()
    for item in body.statements {
      if let declaration=item.item.as(VariableDeclSyntax.self),declaration.bindingSpecifier.text=="var"{
        for binding in declaration.bindings{
          guard let name=binding.pattern.as(IdentifierPatternSyntax.self)?.identifier.text,
                binding.typeAnnotation==nil || binding.typeAnnotation?.type.trimmedDescription=="Int",
                binding.initializer?.value.is(IntegerLiteralExprSyntax.self)==true else{continue}
          locals[name]=binding
        }
      }
      guard let loop=item.item.as(ForStmtSyntax.self)?.body ?? item.item.as(WhileStmtSyntax.self)?.body
        else{continue}
      for step in loop.statements {
        guard let operation=step.item.as(SequenceExprSyntax.self) else{continue}
        let tokens=operation.tokens(viewMode:.sourceAccurate).map(\.text)
        guard let equal=tokens.firstIndex(where:{["=","*=","+="].contains($0)}) else{continue}
        let names=Set(tokens.prefix(equal).filter{locals[$0] != nil})
        let right=tokens.dropFirst(equal+1)
        // Restrict the read set to integer literals and the same set of
        // variables, never an array subscript or user-defined operator.
        guard names.contains(returned),
              tokens.prefix(equal).allSatisfy({names.contains($0)||["(",")",","].contains($0)}),
              right.allSatisfy({names.contains($0)||["(",")",",","+","-","*"].contains($0)||Int64($0) != nil})
          else{continue}
        let multiplies=tokens[equal]=="*=" || right.contains("*")
        let sums=right.contains("+") && right.filter{names.contains($0)}.count>=2
        if multiplies || sums || (tokens[equal]=="+=" && right.contains(returned)){
          used.formUnion(names)
        }
      }
    }
    guard used.contains(returned) else{return nil}
    function=method.name.text
    self.result=result
    variables=used.compactMap{locals[$0]}
  }
}

private final class IntegerAssignments:SyntaxVisitor {
  var calls=[String:Set<String>]()
  override func visit(_ expression:SequenceExprSyntax)->SyntaxVisitorContinueKind{
    let parts=Array(expression.elements)
    guard parts.count==3,parts[1].is(AssignmentExprSyntax.self) else{return .visitChildren}
    var assigned=parts[2]
    if let attempt=assigned.as(TryExprSyntax.self){assigned=attempt.expression}
    if let task=assigned.as(AwaitExprSyntax.self){assigned=task.expression}
    guard let call=assigned.as(FunctionCallExprSyntax.self) else{return .visitChildren}
    func member(_ expr:ExprSyntax)->String?{
      if let ref=expr.as(DeclReferenceExprSyntax.self){return ref.baseName.text}
      if let ref=expr.as(MemberAccessExprSyntax.self),ref.base?.trimmedDescription=="self"{
        return ref.declName.baseName.text
      }
      return nil
    }
    if let property=member(parts[0]),let name=member(call.calledExpression){
      calls[name,default:[]].insert(property)
    }
    return .visitChildren
  }
}

final class Models: SyntaxVisitor {
  let catalog:Catalog
  init(catalog:Catalog){
    self.catalog=catalog
    super.init(viewMode:.sourceAccurate)
  }
  var edits: [Edit] = []
  override func visit(_ node:GenericParameterSyntax)->SyntaxVisitorContinueKind{
    guard let bound=node.inheritedType,bound.trimmedDescription=="UIViewController",
      let declaration=node.parent?.parent?.parent else{return .visitChildren}
    let uses=DefaultConstruction(node.name.text)
    uses.walk(declaration)
    if uses.found{replaceController(bound)}
    return .visitChildren
  }
  private func replaceController(_ type:TypeSyntax){
    let start=type.positionAfterSkippingLeadingTrivia.utf8Offset
    let end=type.endPositionBeforeTrailingTrivia.utf8Offset
    edits.append(Edit(bytes:start..<end,replacement:"PocketDefaultController"))
  }
  var initializerEpilogues=[Int:String]()
  var problems: [String] = []
  var widenedIdentifier=false
  var widenedArithmetic=false
  private func widenRecurrences(_ node:ClassDeclSyntax){
    let members=node.memberBlock.members
    let methods=members.compactMap{$0.decl.as(FunctionDeclSyntax.self)}
    let recurrences=methods.compactMap(IntegerRecurrence.init)
    guard !recurrences.isEmpty else{return}
    let assignments=IntegerAssignments(viewMode:.sourceAccurate)
    for method in methods{if let body=method.body{assignments.walk(body)}}
    var properties=[String:TypeSyntax]()
    for item in members{
      guard let variable=item.decl.as(VariableDeclSyntax.self),variable.bindings.count==1,
            let binding=variable.bindings.first,binding.accessorBlock==nil,
            let name=binding.pattern.as(IdentifierPatternSyntax.self)?.identifier.text,
            let annotation=binding.typeAnnotation?.type else{continue}
      let word=annotation.as(OptionalTypeSyntax.self)?.wrappedType ?? annotation
      if word.trimmedDescription=="Int"{properties[name]=word}
    }
    var outputs=Set<String>()
    for pattern in recurrences{
      guard let results=assignments.calls[pattern.function],!results.isDisjoint(with:properties.keys),
            methods.filter({$0.name.text==pattern.function}).count==1 else{continue}
      for variable in pattern.variables{
        if let type=variable.typeAnnotation?.type {insert("64",at:type.endPositionBeforeTrailingTrivia)}
        else{insert(": Int64",at:variable.pattern.endPositionBeforeTrailingTrivia)}
      }
      insert("64",at:pattern.result.endPositionBeforeTrailingTrivia)
      outputs.formUnion(results)
      widenedArithmetic=true
    }
    for name in outputs{
      if let type=properties[name]{insert("64",at:type.endPositionBeforeTrailingTrivia)}
    }
  }
  override func visit(_ node:StructDeclSyntax)->SyntaxVisitorContinueKind{
    // Decoded IDs can exceed 2^31 even without a single integer literal
    // in the app. Restrict this inference to immutable stored IDs with
    // synthesized decoding, leaving initializers and indices alone.
    let decoded=decodeIDs && node.inheritanceClause?.inheritedTypes.contains(where:{
      ["Codable","Swift.Codable","Decodable","Swift.Decodable"].contains($0.type.trimmedDescription)
    })==true
    let fields=catalog.wideFields[node.name.text] ?? []
    guard decoded || !fields.isEmpty,
      node.parent?.is(CodeBlockItemSyntax.self)==true,
      !node.memberBlock.members.contains(where:{$0.decl.is(InitializerDeclSyntax.self)})
      else{return .visitChildren}
    for item in node.memberBlock.members{
      guard let decl=item.decl.as(VariableDeclSyntax.self),decl.attributes.isEmpty,
        !decl.modifiers.contains(where:{$0.name.text=="static"}),decl.bindings.count==1,
        let binding=decl.bindings.first,binding.accessorBlock==nil,
        let field=binding.pattern.as(IdentifierPatternSyntax.self)?.identifier.text,
        let type=binding.typeAnnotation?.type,
        let word=(type.as(OptionalTypeSyntax.self)?.wrappedType ?? type).as(IdentifierTypeSyntax.self),
        word.name.text=="Int" || word.name.text=="UInt" else{continue}
      if !fields.contains(field) {
        guard decoded,field=="id",decl.bindingSpecifier.text=="let",binding.initializer==nil else{continue}
        widenedIdentifier=true
      }
      insert("64",at:word.name.endPositionBeforeTrailingTrivia)
    }
    return .visitChildren
  }

  func insert(_ text: String, at position: AbsolutePosition) {
    let offset = position.utf8Offset
    edits.append(Edit(bytes: offset..<offset, replacement: text))
  }
  // Expand the environment macro using the original Swift initializer.
  // Restrict it to stored properties in EnvironmentValues extensions.
  // Nested keys keep inferred and private value types in the same scope.
  func environmentEntry(_ node:VariableDeclSyntax)->Bool {
    guard node.bindings.count==1, let field=node.bindings.first, field.accessorBlock==nil,
          let raw=field.pattern.as(IdentifierPatternSyntax.self)?.identifier.text,
          let attr=attributes(node.attributes).first(where:{
            ["Entry","SwiftUI.Entry"].contains($0.attributeName.trimmedDescription)
          }),let ext=node.parent?.parent?.parent?.parent?.as(ExtensionDeclSyntax.self),
          ["EnvironmentValues","SwiftUI.EnvironmentValues"].contains(ext.extendedType.trimmedDescription)
    else{return false}
    let type=field.typeAnnotation?.type.trimmedDescription
    let initial=field.initializer?.value.trimmedDescription
    guard initial != nil || type?.hasSuffix("?")==true else{return false}
    let key="_PocketEnvironment_"+raw.replacingOccurrences(of:"`",with:"")
    let annotation=type.map{": "+$0} ?? ""
    let accessLevel=type != nil ? "private ":(node.modifiers.contains{$0.name.text=="public"} ? "public ":"")
    let declaration="\(accessLevel)enum \(key): SwiftUI.EnvironmentKey { static let defaultValue\(annotation) = \(initial ?? "nil") }; "
    let attrRange=attr.positionAfterSkippingLeadingTrivia.utf8Offset..<attr.endPositionBeforeTrailingTrivia.utf8Offset
    edits.append(Edit(bytes:attrRange,replacement:declaration))
    let start=field.pattern.endPositionBeforeTrailingTrivia.utf8Offset
    let end=field.endPositionBeforeTrailingTrivia.utf8Offset
    let value=type ?? key+".Value"
    let access=": \(value) { get { self[\(key).self] } set { self[\(key).self] = newValue } }"
    edits.append(Edit(bytes:start..<end,replacement:access))
    return true
  }
  // In this preview iOS 26 is available. Remove a legacy Objective-C
  // selector fallback only when an unconditional return makes it dead code.
  // Keep source locations intact and never lower arbitrary selectors.
  override func visit(_ block:CodeBlockSyntax)->SyntaxVisitorContinueKind {
    guard block.statements.count>1 else{return .visitChildren}
    for statement in block.statements.dropLast(){
      guard let conditional=statement.item.as(ExpressionStmtSyntax.self)?.expression.as(IfExprSyntax.self)
              ?? statement.item.as(IfExprSyntax.self),
            conditional.elseBody==nil, conditional.conditions.count==1,
            let condition=conditional.conditions.first?.condition.as(AvailabilityConditionSyntax.self),
            condition.trimmedDescription.filter({!$0.isWhitespace}).range(
              of:#"^#available\(iOS(?:[1-9]|1[0-9]|2[0-5])(?:\.\d+)*,\*\)$|^#available\(iOS26(?:\.0)*,\*\)$"#,
              options:.regularExpression) != nil,
            conditional.body.statements.last?.item.is(ReturnStmtSyntax.self)==true
      else{continue}
      let tail=block.statements.drop(while:{$0.id != statement.id}).dropFirst().map(\.description).joined()
      guard tail.contains("NSSelectorFromString(") else{continue}
      let start=statement.endPosition.utf8Offset,end=block.statements.endPosition.utf8Offset
      edits.append(Edit(bytes:start..<end,replacement:String(tail.filter{$0=="\n"})))
      break
    }
    return .visitChildren
  }
  // iOS 13 code often owned an ObservableObject by initializing it inline.
  // The browser re-evaluates its ancestor bodies on every transaction. Give
  // only a directly constructed model an owner slot, leaving values supplied
  // by a parent, shared instances and ordinary property references untouched.
  override func visit(_ node:VariableDeclSyntax)->SyntaxVisitorContinueKind {
    if environmentEntry(node){return .skipChildren}
    guard node.bindings.count==1,
          let attr=attributes(node.attributes).first(where:{
            ["ObservedObject","SwiftUI.ObservedObject"].contains($0.attributeName.trimmedDescription)
          }),
          let call=node.bindings.first?.initializer?.value.as(FunctionCallExprSyntax.self),
          let name=call.calledExpression.as(DeclReferenceExprSyntax.self)?.baseName.text,
          name.first?.isUppercase==true
    else{return .visitChildren}
    let attribute=attr.attributeName
    edits.append(Edit(bytes:attribute.positionAfterSkippingLeadingTrivia.utf8Offset..<attribute.endPositionBeforeTrailingTrivia.utf8Offset,
                      replacement:"StateObject"))
    return .visitChildren
  }
  // For a paged TabView, building ForEach pages just to discard all but
  // the selected one can dominate every tap. Preserve the original .tag
  // expression, deferring only the view to its left. Limit this lowering
  // to a single, directly tagged page per iteration. Regular tab bars,
  // pickers, multi-statement rows and unrelated .tag methods are unchanged.
  override func visit(_ node:FunctionCallExprSyntax) -> SyntaxVisitorContinueKind {
    // A parameterless destination owns its stored values for the lifetime
    // of the push. Recreating it on every inner tap can invalidate IDs in
    // @State. Never freeze a destination that captures parent inputs.
    if node.calledExpression.as(DeclReferenceExprSyntax.self)?.baseName.text == "NavigationLink",
       let statements = node.trailingClosure?.statements, statements.count == 1,
       let call = statements.first?.item.as(FunctionCallExprSyntax.self),
       call.arguments.isEmpty, call.trailingClosure == nil,
       let type = call.calledExpression.as(DeclReferenceExprSyntax.self)?.baseName.text,
       type.first?.isUppercase == true {
      insert("._pocketKeepDestination()", at: node.endPositionBeforeTrailingTrivia)
    }
    guard let name=node.calledExpression.as(DeclReferenceExprSyntax.self),
          name.baseName.text=="TabView",let content=node.trailingClosure,
          let member=node.parent?.as(MemberAccessExprSyntax.self),
          member.declName.baseName.text=="tabViewStyle",
          let style=member.parent?.as(FunctionCallExprSyntax.self)?.arguments.first?.expression,
          style.trimmedDescription.hasPrefix(".page")
    else {return .visitChildren}
    for item in content.statements {
      guard let rows=item.item.as(FunctionCallExprSyntax.self),
            rows.calledExpression.as(DeclReferenceExprSyntax.self)?.baseName.text=="ForEach",
            let body=rows.trailingClosure?.statements,body.count==1,
            let tag=body.first?.item.as(FunctionCallExprSyntax.self),
            let access=tag.calledExpression.as(MemberAccessExprSyntax.self),
            access.declName.baseName.text=="tag",tag.arguments.count==1,
            let page=access.base?.as(FunctionCallExprSyntax.self),
            page.calledExpression.as(DeclReferenceExprSyntax.self) != nil
      else {continue}
      insert("SwiftUI.DeferredPage(",at:page.positionAfterSkippingLeadingTrivia)
      insert(")",at:page.endPositionBeforeTrailingTrivia)
    }
    return .visitChildren
  }
  func erase(_ attr: AttributeSyntax) {
    let lower = attr.positionAfterSkippingLeadingTrivia.utf8Offset
    let upper = attr.endPositionBeforeTrailingTrivia.utf8Offset
    // Preserve source locations even for multiline attribute arguments.
    let blank = attr.trimmedDescription.utf8.map { $0 == 10 || $0 == 13 ? $0 : 32 }
    edits.append(Edit(bytes: lower..<upper, replacement: String(decoding: blank, as: UTF8.self)))
  }
  override func visit(_ node: MacroExpansionExprSyntax) -> SyntaxVisitorContinueKind {
    if node.macroName.text == "Predicate" {
      // The WASI SDK omits FoundationMacros. Keep the full, type-checked
      // Swift closure and evaluate it against the preview's local records.
      edits.append(Edit(bytes: node.pound.positionAfterSkippingLeadingTrivia.utf8Offset..<node.macroName.endPositionBeforeTrailingTrivia.utf8Offset, replacement: "PocketPredicate"))
    }
    return .visitChildren
  }
  // The worker runs on one executor. Keep Swift's actor isolation and give
  // each actor its own context over the caller's per-preview store.
  override func visit(_ node:ActorDeclSyntax)->SyntaxVisitorContinueKind {
    guard let actor=attributes(node.attributes).first(where:{
      ["ModelActor","SwiftData.ModelActor"].contains($0.attributeName.trimmedDescription)
    }) else{return .visitChildren}
    erase(actor)
    let clause=node.inheritanceClause
    if clause?.inheritedTypes.contains(where:{$0.type.trimmedDescription=="ModelActor"}) != true {
      insert(clause==nil ? ": ModelActor" : ", ModelActor",
             at:clause?.endPositionBeforeTrailingTrivia ?? node.name.endPositionBeforeTrailingTrivia)
    }
    insert(" nonisolated let modelContainer:ModelContainer; let modelContext:ModelContext; init(modelContainer:ModelContainer){ self.modelContainer=modelContainer; self.modelContext=ModelContext(modelContainer) }; ",
           at:node.memberBlock.leftBrace.endPositionBeforeTrailingTrivia)
    return .visitChildren
  }
  override func visit(_ node:ExtensionDeclSyntax)->SyntaxVisitorContinueKind {
    for member in node.memberBlock.members {
      guard let variable=member.decl.as(VariableDeclSyntax.self) else{continue}
      for attr in attributes(variable.attributes) where ["Transient","SwiftData.Transient"].contains(attr.attributeName.trimmedDescription){
        erase(attr)
      }
    }
    return .visitChildren
  }
  // A SwiftData relationship is initialized like a stored property. The
  // temporary projection is computed, so calling its setter before all of
  // the other fields have values would use self too early. Evaluate the RHS
  // at the original assignment and connect both ends after initialization.
  private func seedInverse(in node:ClassDeclSyntax,property:String,cache:String,connect:String){
    for member in node.memberBlock.members{
      guard let initializer=member.decl.as(InitializerDeclSyntax.self),
        !initializer.modifiers.contains(where:{$0.name.text=="convenience"}),
        let body=initializer.body else{continue}
      var shadowed=initializer.signature.parameterClause.parameters.contains{
        ($0.secondName ?? $0.firstName).text==property
      }
      for statement in body.statements{
        if let local=statement.item.as(VariableDeclSyntax.self),
          local.bindings.contains(where:{$0.pattern.trimmedDescription==property}){shadowed=true}
        guard let seq=statement.item.as(SequenceExprSyntax.self),
          let lhs=seq.elements.first,
          let equal=seq.elements.dropFirst().first?.as(AssignmentExprSyntax.self),
          lhs.trimmedDescription=="self."+property || (!shadowed && lhs.trimmedDescription==property)
          else{continue}
        let lower=lhs.positionAfterSkippingLeadingTrivia.utf8Offset
        let upper=equal.endPositionBeforeTrailingTrivia.utf8Offset
        edits.append(Edit(bytes:lower..<upper,replacement:"self.\(cache) = PocketInverse(initial:"))
        insert(")",at:seq.endPositionBeforeTrailingTrivia)
        if let last=body.statements.last{
          let offset=last.item.endPositionBeforeTrailingTrivia.utf8Offset
          initializerEpilogues[offset,default:""]+="; "+connect
        }
        break
      }
    }
  }
  override func visit(_ node: ClassDeclSyntax) -> SyntaxVisitorContinueKind {
    // The WASI NSObject initializer is nonisolated. Give a main-actor
    // application delegate a distinct designated initializer so its
    // original setup stays on that actor, including calls to app models.
    if let bases=node.inheritanceClause?.inheritedTypes,
       bases.first?.type.trimmedDescription=="NSObject",
       bases.contains(where:{$0.type.trimmedDescription=="UIApplicationDelegate"}),
       attributes(node.attributes).contains(where:{$0.attributeName.trimmedDescription=="MainActor"}){
      for member in node.memberBlock.members{
        guard let initializer=member.decl.as(InitializerDeclSyntax.self),
          initializer.signature.parameterClause.parameters.isEmpty,
          let modifier=initializer.modifiers.first(where:{$0.name.text=="override"}) else{continue}
        let start=modifier.name.positionAfterSkippingLeadingTrivia.utf8Offset
        edits.append(Edit(bytes:start..<(start+8),replacement:"        "))
        insert("_ pocketLaunch:Void=()",at:initializer.signature.parameterClause.leftParen.endPositionBeforeTrailingTrivia)
      }
    }
    if checkArithmetic,modelAttribute(node)==nil {widenRecurrences(node)}
    if catalog.defaultControllers,
      let base=node.inheritanceClause?.inheritedTypes.first?.type,base.trimmedDescription=="UIViewController",
      !node.memberBlock.members.contains(where:{$0.decl.is(InitializerDeclSyntax.self)}){
      replaceController(base)
    }
    guard let model=modelAttribute(node) else{return .visitChildren}
    erase(model)
    if !node.modifiers.contains(where: { $0.name.text == "final" }) {
      insert("final ", at: node.classKeyword.positionAfterSkippingLeadingTrivia)
    }
    let clause = node.inheritanceClause
    let types = clause?.inheritedTypes.map { $0.type.trimmedDescription } ?? []
    if !types.contains("PersistentModel") {
      insert(clause == nil ? ": PersistentModel" : ", PersistentModel",
             at: clause?.endPositionBeforeTrailingTrivia ?? node.name.endPositionBeforeTrailingTrivia)
    }

    var hasID = false
    var unique: [String] = []
    var attach="",cascade="",storage=""
    var codingKeys=[String]()
    var transient=false
    for member in node.memberBlock.members {
      guard let variable = member.decl.as(VariableDeclSyntax.self),
        !variable.modifiers.contains(where: { ["class","static"].contains($0.name.text) }) else { continue }
      var isUnique=false
      var isTransient=false
      for attr in variable.attributes.compactMap({$0.as(AttributeSyntax.self)}) {
        switch attr.attributeName.trimmedDescription {
        case "Attribute","SwiftData.Attribute":
          isUnique = attr.trimmedDescription.contains(".unique")
          erase(attr)
        case "Relationship","SwiftData.Relationship":
          if attr.trimmedDescription.contains("inverse:") && !attr.trimmedDescription.contains("\\") {
            problems.append("The inverse on \(node.name.text) needs a typed key path.")
          }
          erase(attr)
        case "Transient","SwiftData.Transient":
          isTransient=true
          transient=true
          erase(attr)
        default: break
        }
      }
      for binding in variable.bindings {
        guard let name=binding.pattern.as(IdentifierPatternSyntax.self)?.identifier else {continue}
        if name.text == "id" {hasID=true}
        if isUnique {unique.append("AnyHashable(self."+name.trimmedDescription+")")}
        if isTransient{continue}
        let key=Field(model:modelName(node),name:name.text)
        let destination=catalog.resolve(catalog.fields[key]?.destination ?? "",from:key.model)
        let property=name.trimmedDescription
        var changed="pocketChanged()"
        if let info=catalog.fields[key],info.explicit || catalog.models.contains(destination){
          guard catalog.models.contains(destination) else{
            problems.append("Unsupported relationship type for \(key.model).\(property). Expected Model, Model?, [Model] or [Model]?.")
            continue
          }
          let access="self."+property
          if info.cascade {cascade+="\(access).pocketDelete(from:context); "}
          if info.many,let peer=catalog.projectedInverse(of:key,info:info){
            guard let reference=catalog.fields[peer],peer != key,
              peer.model==destination,catalog.resolve(reference.destination,from:peer.model)==key.model else{
              problems.append("Expected a distinct matching inverse for \(key.model).\(property).")
              continue
            }
            let cache="_pocketInverse_\(name.text)"
            storage+="private var \(cache)=PocketInverse<\(info.destination)>(); "
            codingKeys.append(cache)
            let lower=binding.pattern.endPositionBeforeTrailingTrivia.utf8Offset
            let upper=binding.endPositionBeforeTrailingTrivia.utf8Offset
            let target=peer.name
            let previous=info.optional ? "(\(access) ?? [])" : access
            let incoming=info.optional ? "(newValue ?? [])" : "newValue"
            let match:String,link:String,unlink:String
            if reference.many{
              let rows=reference.optional ? "(item.\(target) ?? [])":"item.\(target)"
              match=reference.optional ? "$0.\(target)?.contains(self)==true":"$0.\(target).contains(self)"
              link="if !\(rows).contains(self){item.\(target) = \(rows) + [self]}"
              unlink="item.\(target)\(reference.optional ? "?" : "").removeAll{$0==self}"
            }else{
              match="$0.\(target)==self"
              link="item.\(target)=self"
              unlink=reference.optional ? "item.\(target)=nil":""
            }
            let connect="self.\(cache).connect{item in \(link)}"
            seedInverse(in:node,property:property,cache:cache,connect:connect)
            attach+=connect+"; self.\(cache).attach(context); "
            let unset=unlink.isEmpty ? "":"for item in \(previous) where !\(incoming).contains(item) { \(unlink) }; "
            if !unlink.isEmpty && !info.cascade{cascade+="for item in \(previous){\(unlink)}; "}
            let lines=binding.trimmedDescription.filter{$0=="\n"}
            let defaultNil=binding.initializer==nil || binding.initializer?.value.is(NilLiteralExprSyntax.self)==true
            let query=info.optional ? "optionalRows(of:self,defaultNil:\(defaultNil))":"rows(of:self)"
            let replace=info.optional ? "replaceOptional":"replace"
            let suffix=info.optional ? "?":""
            let replacement=": [\(info.destination)]\(suffix) { get { \(cache).\(query){\(match)} } set { \(unset)for item in \(incoming) { \(link) }; \(cache).\(replace)(newValue,of:self); pocketChanged() } }"+lines
            edits.append(Edit(bytes:lower..<upper,replacement:replacement))
            continue
          }
          insert("@PocketLink ",at:variable.modifiers.first?.positionAfterSkippingLeadingTrivia ?? variable.bindingSpecifier.positionAfterSkippingLeadingTrivia)
          attach+="\(access).pocketInsert(into:context); "
          changed+="; if let context=modelContext { \(access).pocketInsert(into:context) }"
        }
        if binding.accessorBlock==nil{codingKeys.append(property)}
        // Stored fields receive an invalidation hook. Computed properties
        // stay intact and are left out of Swift's synthesized Codable payload.
        if variable.bindingSpecifier.text=="var",binding.accessorBlock==nil,variable.bindings.count==1 {
          let optional=catalog.fields[key].map{$0.optional && catalog.models.contains(destination)} ?? false
          let initial=optional && binding.initializer==nil ? " = nil":""
          insert(initial+" { didSet { \(changed) } }",at:binding.endPositionBeforeTrailingTrivia)
        }
      }
    }
    var members = " var persistentModelID=PersistentIdentifier(); "+storage
    if transient{
      let cases=(["persistentModelID"]+codingKeys).joined(separator:",")
      members+="private enum CodingKeys:String,CodingKey {case \(cases)}; "
    }
    if !attach.isEmpty{members+="func pocketInsertLinks(_ context: ModelContext){ \(attach) }; "}
    if !cascade.isEmpty{members+="func pocketDeleteLinks(_ context: ModelContext){ \(cascade) }; "}
    if !hasID { members+="var id:PersistentIdentifier { persistentModelID }; " }
    if !unique.isEmpty {
      members+="var pocketUnique:[AnyHashable] { ["+unique.joined(separator:",")+"] }; "
    }
    insert(members, at: node.memberBlock.leftBrace.endPositionBeforeTrailingTrivia)
    return .visitChildren
  }
}

// Each generated source directory is one compilation unit. Two libraries
// may have private models with the same name and different relationships.
var catalogs=[URL:Catalog]()
var inputs=[(URL,String,SourceFileSyntax,Catalog)]()
let options=CommandLine.arguments.dropFirst().prefix(while:{$0.hasPrefix("--")})
let checkWidth=options.contains("--wide-fields")
let decodeIDs=options.contains("--decoded-ids")
let checkArithmetic=options.contains("--wide-arithmetic")
for filename in CommandLine.arguments.dropFirst(1+options.count) {
  let file = URL(fileURLWithPath:filename)
  let input=try String(contentsOf:file, encoding:.utf8)
  guard checkWidth || decodeIDs || checkArithmetic || input.contains("@Model") || input.contains("@SwiftData.Model") || input.contains("#Predicate")
    || input.contains("tabViewStyle") || input.contains("@ObservedObject") || input.contains("@SwiftUI.ObservedObject")
    || input.contains("NavigationLink") || input.contains("@Entry") || input.contains("@SwiftUI.Entry")
    || input.contains("NSSelectorFromString") || input.contains("UIViewController")
    else {continue}
  let tree=Parser.parse(source:input)
  let root=file.deletingLastPathComponent()
  let catalog=catalogs[root] ?? Catalog(viewMode:.sourceAccurate)
  catalogs[root]=catalog
  catalog.walk(tree)
  inputs.append((file,input,tree,catalog))
}
for catalog in catalogs.values{catalog.link()}
for (file,input,tree,catalog) in inputs{
  let pass=Models(catalog:catalog)
  pass.walk(tree)
  if pass.widenedIdentifier {print("Widened decoded ID")}
  if pass.widenedArithmetic {print("Widened arithmetic")}
  // A final relationship assignment can close at this same source offset.
  for (offset,code) in pass.initializerEpilogues{
    pass.edits.append(Edit(bytes:offset..<offset,replacement:code))
  }
  if !pass.problems.isEmpty {
    for problem in pass.problems {
      FileHandle.standardError.write(Data("\(file.lastPathComponent): error: \(problem)\n".utf8))
    }
    exit(1)
  }
  let bytes = Array(input.utf8)
  var output = Data()
  var offset=0
  for edit in pass.edits.sorted(by:{$0.bytes.lowerBound < $1.bytes.lowerBound}) {
    guard edit.bytes.lowerBound>=offset else {continue}
    output.append(contentsOf: bytes[offset..<edit.bytes.lowerBound])
    output.append(contentsOf: edit.replacement.utf8)
    offset=edit.bytes.upperBound
  }
  output.append(contentsOf:bytes[offset...])
  try output.write(to:file)
}
