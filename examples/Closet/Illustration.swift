import SwiftUI

struct Outfit {
    let title, caption: String
    let jacket, pants, bag: Color

    init(_ title: String, _ caption: String, _ colors: [Int]) {
        func rgb(_ value: Int) -> Color {
            Color(
                red: Double(value >> 16) / 255, green: Double((value >> 8) & 255) / 255,
                blue: Double(value & 255) / 255)
        }
        self.title = title
        self.caption = caption
        jacket = rgb(colors[0])
        pants = rgb(colors[1])
        bag = rgb(colors[2])
    }
}

let outfits = [
    Outfit("陶土与靛蓝", "短款工装夹克  ·  直筒牛仔裤  ·  帆布包", [0xBB5130, 0x334968, 0xD6BA7F]),
    Outfit("林间晨光", "苔绿夹克  ·  浅卡其裤  ·  皮革手袋", [0x526350, 0xD3C19C, 0x99472C]),
    Outfit("雾蓝通勤", "雾蓝外套  ·  炭黑长裤  ·  奶油色手袋", [0x7093A8, 0x292F32, 0xD7C399]),
    Outfit("浓缩咖啡", "咖色夹克  ·  沙色长裤  ·  深棕手袋", [0x734939, 0xBAAB90, 0x372F2C]),
    Outfit("海岸慢行", "蓝色工装外套  ·  米色长裤  ·  橙色提袋", [0x2356AB, 0xDDCDAE, 0xED6533]),
    Outfit("周日市集", "树莓色外套  ·  深蓝长裤  ·  柠檬黄手袋", [0x9E3F5B, 0x253652, 0xEBBB41]),
]

struct FlatLay: View {
    let look: Outfit

    var body: some View {
        Canvas { ctx, size in
            let scale = min(size.width / 300, size.height / 228)
            let x0 = (size.width - 300 * scale) / 2
            let y0 = (size.height - 228 * scale) / 2
            let shade = Color.black.opacity(0.16)
            let seam = Color.white.opacity(0.45)
            func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
                CGPoint(x: x0 + x * scale, y: y0 + y * scale)
            }
            func path(_ xy: [CGFloat], _ close: Bool) -> Path {
                var outline = Path()
                outline.move(to: point(xy[0], xy[1]))
                for i in stride(from: 2, to: xy.count, by: 2) {
                    outline.addLine(to: point(xy[i], xy[i + 1]))
                }
                if close { outline.closeSubpath() }
                return outline
            }
            func cut(_ xy: [CGFloat], _ color: Color) {
                ctx.fill(path(xy, true), with: .color(color))
            }
            func stitch(_ xy: [CGFloat], _ color: Color, _ width: CGFloat = 1) {
                ctx.stroke(path(xy, false), with: .color(color), lineWidth: width * scale)
            }

            // Wide leg jeans with pockets, inset seams and turned cuffs.
            cut([191, 16, 271, 16, 291, 205, 244, 211, 232, 91, 217, 211, 172, 205], look.pants)
            cut([191, 16, 271, 16, 272, 27, 190, 27], shade)
            cut([232, 91, 226, 70, 211, 210, 217, 211], shade)
            stitch([190, 27, 272, 27], seam)
            stitch([211, 28, 206, 41, 188, 50], seam)
            stitch([250, 28, 256, 41, 274, 49], seam)
            stitch([233, 27, 233, 53, 225, 60, 225, 27], seam)
            stitch([194, 49, 179, 194, 217, 199], seam)
            stitch([268, 49, 283, 194, 243, 199], seam)
            stitch([203, 16, 203, 30], seam, 3)
            stitch([259, 16, 259, 30], seam, 3)
            stitch([233, 21, 236, 21], .white, 3)

            // Jacket, collar, placket, buttons and patch pockets.
            cut(
                [
                    59, 14, 106, 14, 139, 29, 165, 125, 142, 131, 124, 71, 128, 144,
                    36, 144, 39, 71, 23, 131, 0, 125, 25, 29,
                ], look.jacket)
            cut([32, 36, 40, 79, 36, 144, 46, 144], shade)
            cut([136, 40, 124, 79, 128, 144, 118, 144], shade)
            cut([59, 14, 107, 14, 83, 47], shade)
            cut([60, 14, 106, 14, 83, 35], .white)
            cut([60, 10, 83, 37, 105, 10, 114, 24, 99, 45, 83, 39, 65, 45, 51, 24], look.jacket)
            stitch([52, 23, 65, 45, 83, 37, 99, 45, 114, 23], seam)
            stitch([83, 38, 83, 144], shade, 5)
            for i in 0..<6 {
                let y = CGFloat(i) * 16 + 50
                ctx.fill(
                    Path(
                        ellipseIn: CGRect(
                            x: point(81, y).x, y: point(81, y).y,
                            width: 3.5 * scale, height: 3.5 * scale)), with: .color(.white))
            }
            stitch([45, 55, 71, 55, 71, 79, 58, 83, 45, 79, 45, 55], seam)
            stitch([96, 55, 121, 55, 121, 79, 108, 83, 96, 79, 96, 55], seam)
            stitch([36, 137, 128, 137], seam)
            stitch([2, 118, 25, 124], seam)
            stitch([139, 124, 163, 118], seam)

            // Small structured handbag and two-tone strap.
            stitch([64, 183, 64, 165, 70, 159, 93, 159, 99, 165, 99, 183], look.bag, 5)
            cut([47, 176, 116, 176, 124, 218, 39, 218], look.bag)
            cut([47, 176, 56, 218, 39, 218], shade)
            stitch([55, 178, 57, 194, 109, 194, 111, 178], seam)
            cut([77, 190, 87, 190, 87, 198, 77, 198], shade)
        }
    }
}

#Preview("配色速览") {
    @Previewable @State var index = 0

    VStack(spacing: 18) {
        FlatLay(look: outfits[index]).frame(height: 248)
        Text(outfits[index].title).font(.title2).bold()
        Button("下一套") { index = (index + 1) % outfits.count }
            .buttonStyle(.borderedProminent)
    }
    .padding(22)
}
