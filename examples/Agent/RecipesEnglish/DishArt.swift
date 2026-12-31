import SwiftUI

/// A dish seen from above, drawn from the colors and shapes of its ingredients
struct DishArt: View {
    let recipe: Recipe

    var body: some View {
        Canvas { context, size in
            let side: Double = Double(min(size.width, size.height))
            let center = CGPoint(x: size.width / 2, y: size.height / 2)
            drawPlate(context, center: center, radius: side / 2)
            let foodRadius: Double = side * 0.36
            for index in recipe.toppings.indices {
                drawTopping(recipe.toppings[index], layer: index, context: context,
                            center: center, radius: foodRadius)
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }

    private func circle(_ center: CGPoint, _ radius: Double) -> Path {
        Path(ellipseIn: CGRect(x: Double(center.x) - radius, y: Double(center.y) - radius,
                               width: radius * 2, height: radius * 2))
    }

    private func drawPlate(_ context: GraphicsContext, center: CGPoint, radius: Double) {
        let shadowCenter = CGPoint(x: center.x, y: center.y + CGFloat(radius * 0.05))
        context.fill(circle(shadowCenter, radius * 0.95), with: .color(Color.black.opacity(0.22)))
        context.fill(circle(center, radius * 0.95), with: .color(Color(red: 0.97, green: 0.98, blue: 0.98)))
        context.stroke(circle(center, radius * 0.88), with: .color(recipe.category.color.opacity(0.55)),
                       lineWidth: CGFloat(radius * 0.025))
        context.fill(circle(center, radius * 0.79), with: .color(Color(red: 0.84, green: 0.87, blue: 0.88)))
        context.fill(circle(center, radius * 0.76), with: .color(recipe.base))
    }

    private func drawTopping(_ topping: Topping, layer: Int, context: GraphicsContext,
                             center: CGPoint, radius: Double) {
        for i in 0..<topping.count {
            let progress: Double = (Double(i) + 0.5) / Double(topping.count)
            let angle: Double = Double(i) * 2.39996 + Double(layer) * 1.3
            let distance: Double = radius * 0.86 * progress.squareRoot()
            let length: Double = radius * topping.size

            var piece = context
            if topping.shape == .strand {
                piece.translateBy(x: center.x, y: center.y)
                piece.rotate(by: .radians(angle))
                let width: Double = length * (0.7 + 0.3 * progress) * 2
                let height: Double = width * (0.25 + 0.65 * progress)
                let loop = Path(ellipseIn: CGRect(x: -width / 2, y: -height / 2, width: width, height: height))
                let shade: Double = i % 2 == 0 ? 1.0 : 0.7
                piece.stroke(loop, with: .color(topping.color.opacity(shade)), lineWidth: CGFloat(radius * 0.05))
                continue
            }

            let x: Double = Double(center.x) + cos(angle) * distance
            let y: Double = Double(center.y) + sin(angle) * distance
            piece.translateBy(x: CGFloat(x), y: CGFloat(y))
            piece.rotate(by: .radians(angle * 1.7))

            let width: Double = length * 1.15
            let height: Double = topping.shape == .sliver ? length * 0.3 : (topping.shape == .chunk ? length * 0.9 : width)
            let rect = CGRect(x: -width / 2, y: -height / 2, width: width, height: height)
            let corner: Double = topping.shape == .chunk ? height * 0.28 : height / 2
            let shape = Path(roundedRect: rect, cornerRadius: CGFloat(corner))
            let drop = shape.offsetBy(dx: 0, dy: CGFloat(radius * 0.025))
            piece.fill(drop, with: .color(Color.black.opacity(0.22)))
            piece.fill(shape, with: .color(topping.color))

            let shine = CGRect(x: -width * 0.3, y: -height * 0.32, width: width * 0.45, height: height * 0.22)
            piece.fill(Path(ellipseIn: shine), with: .color(Color.white.opacity(0.28)))
        }
    }
}
