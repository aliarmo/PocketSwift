#sourceLocation(file:"PocketSwift+Distributions.swift",line:1)
import func WASILibc.cos
import func WASILibc.log

// Truncated, centered normal distribution. A preview does not promise the
// same random sequence as a specific Apple device.
final class GKGaussianDistribution {
  let lowestValue,highestValue:Int
  init(lowestValue:Int,highestValue:Int){
    self.lowestValue=lowestValue
    self.highestValue=max(lowestValue,highestValue)
  }
  private func sample(_ lo:Int,_ hi:Int)->Int{
    guard hi>lo else{return lo}
    let x=Double.random(in:Double.leastNormalMagnitude...1)
    let z=(-2*log(x)).squareRoot()*cos(Double.random(in:0..<(2*Double.pi)))
    let result=(Double(lo)+(Double(hi)-Double(lo))*(0.5+z/6)).rounded()
    if result>=Double(hi){return hi}
    if result<=Double(lo){return lo}
    return Int(result)
  }
  func nextInt()->Int{sample(lowestValue,highestValue)}
  func nextInt(upperBound:Int)->Int{upperBound>1 ? sample(0,upperBound-1):0}
}
