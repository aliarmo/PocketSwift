#sourceLocation(file:"PocketSwift+CalendarView.swift",line:1)
// Retained by UIViewRepresentable's coordinator. Use real calendar
// components for both display and selection, including DST boundaries.
class UICalendarSelection {}
protocol UICalendarSelectionMultiDateDelegate:AnyObject {
  func multiDateSelection(_ selection:UICalendarSelectionMultiDate,canSelectDate dateComponents:DateComponents)->Bool
  func multiDateSelection(_ selection:UICalendarSelectionMultiDate,canDeselectDate dateComponents:DateComponents)->Bool
  func multiDateSelection(_ selection:UICalendarSelectionMultiDate,didSelectDate dateComponents:DateComponents)
  func multiDateSelection(_ selection:UICalendarSelectionMultiDate,didDeselectDate dateComponents:DateComponents)
}
extension UICalendarSelectionMultiDateDelegate {
  func multiDateSelection(_ selection:UICalendarSelectionMultiDate,canSelectDate dateComponents:DateComponents)->Bool{true}
  func multiDateSelection(_ selection:UICalendarSelectionMultiDate,canDeselectDate dateComponents:DateComponents)->Bool{true}
  func multiDateSelection(_ selection:UICalendarSelectionMultiDate,didSelectDate dateComponents:DateComponents){}
  func multiDateSelection(_ selection:UICalendarSelectionMultiDate,didDeselectDate dateComponents:DateComponents){}
}
final class UICalendarSelectionMultiDate:UICalendarSelection {
  weak var delegate:UICalendarSelectionMultiDateDelegate?
  private(set) var selectedDates:[DateComponents]=[]
  init(delegate:UICalendarSelectionMultiDateDelegate?){self.delegate=delegate}
  func setSelectedDates(_ dates:[DateComponents],animated:Bool){ selectedDates=dates }
  fileprivate func select(_ parts:DateComponents,selected:Bool,calendar:Calendar){
    if selected {
      guard delegate?.multiDateSelection(self,canDeselectDate:parts) != false,
        let day=calendar.date(from:parts) else{return}
      selectedDates.removeAll{item in
        guard let date=calendar.date(from:item) else{return false}
        return calendar.isDate(day,inSameDayAs:date)
      }
      delegate?.multiDateSelection(self,didDeselectDate:parts)
    }else{
      guard delegate?.multiDateSelection(self,canSelectDate:parts) != false else{return}
      selectedDates.append(parts)
      delegate?.multiDateSelection(self,didSelectDate:parts)
    }
  }
}
final class UICalendarView:SwiftUI.UIView {
  var tintColor:UIColor?
  var calendar=Calendar.current
  var locale:Locale?
  var availableDateRange=DateInterval(start:.distantPast,end:.distantFuture)
  var selectionBehavior:UICalendarSelection?
  private var month=Date()
  var visibleDateComponents:DateComponents{
    get{calendar.dateComponents([.era,.year,.month],from:month)}
    set{setVisibleDateComponents(newValue,animated:false)}
  }
  func setVisibleDateComponents(_ components:DateComponents,animated:Bool){
    if let date=calendar.date(from:components){month=date}
  }
  override func preview()->PocketElement{
    var cal=calendar
    cal.locale=locale ?? SwiftUI.environmentValues.customLocale ?? calendar.locale ?? .current
    if cal.standaloneMonthSymbols.first == "M01" {cal.locale=Locale(identifier:"en_US")}
    let anchor=max(availableDateRange.start,min(availableDateRange.end,month))
    guard let range=cal.dateInterval(of:.month,for:anchor),
      let days=cal.range(of:.day,in:.month,for:anchor) else{return Text("")}
    let first=range.start
    let offset=(cal.component(.weekday,from:first)-cal.firstWeekday+7)%7
    let symbols=cal.veryShortStandaloneWeekdaySymbols
    let months=cal.standaloneMonthSymbols
    let m=cal.component(.month,from:first)-1
    let caption=(months.indices.contains(m) ? months[m] : String(m+1))+" "+String(cal.component(.year,from:first))
    let selection=selectionBehavior as? UICalendarSelectionMultiDate
    let marked=Set((selection?.selectedDates ?? []).compactMap{cal.date(from:$0).map{cal.startOfDay(for:$0)}})
    let color=tintColor.map{Color($0)} ?? .accentColor
    func arrow(_ delta:Int)->PocketElement{
      let prior=delta<0
      let enabled=prior ? range.start>availableDateRange.start : range.end<=availableDateRange.end
      return Button {
        if let date=cal.date(byAdding:.month,value:delta,to:first){self.month=date}
      }label:{
        Image(systemName:prior ? "chevron.left":"chevron.right").frame(width:32,height:34)
      }.disabled(!enabled).accessibilityLabel(prior ? "Previous month":"Next month")
    }
    var rows:[any View]=[HStack(spacing:4){
      Text(caption).font(.headline)
      Spacer()
      arrow(-1)
      arrow(1)
    }]
    let weekdays:[any View]=(0..<7).map{index in
      let i=(cal.firstWeekday-1+index)%7
      return Text(symbols.indices.contains(i) ? symbols[i] : "").font(.caption).foregroundColor(.secondary).frame(maxWidth:.infinity)
    }
    rows.append(HStack(spacing:0){Group(weekdays)})
    let today=cal.startOfDay(for:Date())
    let start=cal.startOfDay(for:availableDateRange.start)
    let end=cal.startOfDay(for:availableDateRange.end)
    for week in 0..<((offset+days.count+6)/7){
      var cells:[any View]=[]
      for column in 0..<7 {
        let index=week*7+column-offset
        guard index>=0,index<days.count,let date=cal.date(byAdding:.day,value:index,to:first) else{
          cells.append(Color.clear.frame(height:36).frame(maxWidth:.infinity))
          continue
        }
        let day=cal.startOfDay(for:date)
        let selected=marked.contains(day)
        let components=cal.dateComponents([.calendar,.timeZone,.era,.year,.month,.day],from:day)
        let number=String(index+days.lowerBound)
        let action=Button{
          selection?.select(components,selected:selected,calendar:cal)
        }label:{
          Text(number).foregroundColor(selected ? .black : day == today ? .accentColor : .primary)
            .frame(width:36,height:36)
            .background(Circle().fill(selected ? color : .clear))
        }
        .disabled(day<start || day>end || selection==nil)
        .accessibilityLabel(caption+" "+number+(selected ? ", selected":""))
        cells.append(action.frame(maxWidth:.infinity))
      }
      rows.append(HStack(spacing:0){Group(cells)})
    }
    return VStack(spacing:6){Group(rows)}.buttonStyle(.plain).padding(.horizontal,14)
  }
}
