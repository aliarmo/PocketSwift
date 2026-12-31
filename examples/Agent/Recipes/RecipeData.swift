import SwiftUI

private enum Food {
    static let tomato = Color(red: 0.88, green: 0.28, blue: 0.18)
    static let egg = Color(red: 0.98, green: 0.80, blue: 0.30)
    static let scallion = Color(red: 0.38, green: 0.65, blue: 0.27)
    static let broccoli = Color(red: 0.22, green: 0.50, blue: 0.22)
    static let meat = Color(red: 0.55, green: 0.24, blue: 0.13)
    static let chicken = Color(red: 0.85, green: 0.58, blue: 0.32)
    static let sauce = Color(red: 0.42, green: 0.19, blue: 0.11)
    static let chili = Color(red: 0.74, green: 0.13, blue: 0.10)
    static let tofu = Color(red: 0.98, green: 0.94, blue: 0.84)
    static let peanut = Color(red: 0.90, green: 0.74, blue: 0.50)
    static let eggplant = Color(red: 0.36, green: 0.20, blue: 0.42)
    static let potato = Color(red: 0.93, green: 0.76, blue: 0.40)
    static let broth = Color(red: 0.93, green: 0.88, blue: 0.70)
    static let melon = Color(red: 0.84, green: 0.93, blue: 0.80)
    static let seaweed = Color(red: 0.20, green: 0.20, blue: 0.27)
    static let noodle = Color(red: 0.95, green: 0.80, blue: 0.50)
    static let rice = Color(red: 0.97, green: 0.91, blue: 0.74)
    static let shrimp = Color(red: 0.96, green: 0.56, blue: 0.42)
    static let milk = Color(red: 0.99, green: 0.96, blue: 0.89)
    static let mango = Color(red: 0.99, green: 0.66, blue: 0.16)
    static let redBean = Color(red: 0.45, green: 0.13, blue: 0.16)
}

enum RecipeData {
    static let all: [Recipe] = [
        tomatoEgg, scallionNoodles, broccoli, braisedPork, mangoSago, ribSoup,
        kungPao, diSanXian, friedRice, mapoTofu, seaweedSoup, milkPudding
    ]

    static let tomatoEgg = Recipe(
        id: "tomato-egg", name: "番茄炒蛋", category: .home,
        summary: "酸甜多汁，汤汁拌饭最香。", minutes: 15, difficulty: "简单", servings: 2,
        base: Food.tomato,
        toppings: [Topping(.chunk, Food.egg, 13, 0.24), Topping(.round, Food.scallion, 12, 0.07)],
        ingredients: [
            Ingredient("番茄", 2, "个"), Ingredient("鸡蛋", 3, "个"), Ingredient("小葱", 1, "根"),
            Ingredient("白糖", 1, "茶匙"), Ingredient("盐", 0.5, "茶匙"), Ingredient("食用油", 2, "汤匙")
        ],
        steps: [
            "番茄切成小块，小葱切葱花。鸡蛋加一小撮盐，充分打散。",
            "锅中倒入一半的油烧热，倒入蛋液，凝固后划成大块，盛出备用。",
            "倒入剩下的油，放番茄中火翻炒约 3 分钟，炒软出汁。",
            "加入白糖和剩余的盐调味，把鸡蛋倒回锅中翻匀。",
            "让鸡蛋吸收汤汁约 30 秒，撒上葱花出锅。"
        ])

    static let braisedPork = Recipe(
        id: "braised-pork", name: "红烧肉", category: .home,
        summary: "小火慢炖，肥而不腻，入口即化。", minutes: 90, difficulty: "中等", servings: 4,
        base: Food.sauce,
        toppings: [Topping(.chunk, Food.meat, 14, 0.27), Topping(.round, Food.scallion, 9, 0.07)],
        ingredients: [
            Ingredient("五花肉", 600, "克"), Ingredient("冰糖", 30, "克"), Ingredient("生姜", 4, "片"),
            Ingredient("小葱", 2, "根"), Ingredient("八角", 2, "个"), Ingredient("料酒", 2, "汤匙"),
            Ingredient("生抽", 2, "汤匙"), Ingredient("老抽", 1, "汤匙"), Ingredient("盐")
        ],
        steps: [
            "五花肉切成 3 厘米见方的块，冷水下锅，煮开后撇去浮沫，捞出用温水冲净并沥干。",
            "锅中放少许油和冰糖，小火炒至琥珀色。",
            "立刻放入五花肉翻炒，让每一块都裹上糖色。",
            "加入姜片、葱段、八角、料酒、生抽和老抽，炒出香味。",
            "倒入没过肉的热水，煮开后转小火，加盖炖 60 分钟。",
            "尝味后加盐，开大火收汁至浓稠油亮即可。"
        ])

    static let kungPao = Recipe(
        id: "kung-pao", name: "宫保鸡丁", category: .home,
        summary: "糊辣荔枝味，花生酥脆，鸡丁滑嫩。", minutes: 25, difficulty: "中等", servings: 2,
        base: Food.sauce,
        toppings: [Topping(.chunk, Food.chicken, 14, 0.21), Topping(.sliver, Food.chili, 8, 0.24),
                   Topping(.round, Food.peanut, 13, 0.09), Topping(.round, Food.scallion, 9, 0.09)],
        ingredients: [
            Ingredient("鸡腿肉", 300, "克"), Ingredient("熟花生米", 50, "克"), Ingredient("干辣椒", 8, "个"),
            Ingredient("花椒", 1, "茶匙"), Ingredient("大葱", 1, "根"), Ingredient("蒜", 3, "瓣"),
            Ingredient("生抽", 2, "汤匙"), Ingredient("香醋", 1.5, "汤匙"), Ingredient("白糖", 1.5, "汤匙"),
            Ingredient("淀粉", 2, "茶匙"), Ingredient("食用油", 2, "汤匙")
        ],
        steps: [
            "鸡腿肉切丁，加一半生抽和一半淀粉抓匀，腌制 10 分钟。",
            "剩余的生抽、淀粉与香醋、白糖、2 汤匙清水调成料汁。大葱切段，蒜切片。",
            "热锅倒油，小火煸香花椒和干辣椒，辣椒变成棕红色即可。",
            "转大火，放入鸡丁炒散，炒至完全变色熟透。",
            "加入葱段和蒜片炒香，倒入搅匀的料汁，快速翻炒至浓稠。",
            "关火，拌入花生米，立即装盘。"
        ])

    static let mapoTofu = Recipe(
        id: "mapo-tofu", name: "麻婆豆腐", category: .home,
        summary: "麻辣鲜烫，一勺就能下半碗饭。", minutes: 20, difficulty: "中等", servings: 2,
        base: Food.chili,
        toppings: [Topping(.chunk, Food.tofu, 15, 0.22), Topping(.round, Food.meat, 18, 0.07),
                   Topping(.round, Food.scallion, 12, 0.07)],
        ingredients: [
            Ingredient("嫩豆腐", 400, "克"), Ingredient("牛肉末", 80, "克"), Ingredient("郫县豆瓣酱", 1.5, "汤匙"),
            Ingredient("蒜", 3, "瓣"), Ingredient("生抽", 1, "汤匙"), Ingredient("淀粉", 1, "汤匙"),
            Ingredient("花椒粉", 1, "茶匙"), Ingredient("小葱", 1, "根"), Ingredient("食用油", 2, "汤匙")
        ],
        steps: [
            "豆腐切成 2 厘米的方块，放入加了少许盐的热水中浸 5 分钟，捞出沥水。",
            "热锅倒油，放牛肉末炒至酥香。",
            "转小火，加入豆瓣酱和蒜末，炒出红油。",
            "倒入约 200 毫升热水和生抽，煮开后放入豆腐，小火煮 5 分钟。",
            "淀粉加水调匀，分两次淋入锅中，轻推豆腐至汤汁浓稠。",
            "盛出，撒上花椒粉和葱花。"
        ])

    static let broccoli = Recipe(
        id: "garlic-broccoli", name: "蒜蓉西兰花", category: .veggie,
        summary: "清爽脆嫩，十分钟就能上桌。", minutes: 10, difficulty: "简单", servings: 2,
        base: Color(red: 0.60, green: 0.74, blue: 0.40),
        toppings: [Topping(.round, Food.broccoli, 16, 0.27), Topping(.chunk, Food.tofu, 16, 0.06)],
        ingredients: [
            Ingredient("西兰花", 1, "颗"), Ingredient("蒜", 5, "瓣"), Ingredient("蚝油或素蚝油", 1, "汤匙"),
            Ingredient("盐", 0.5, "茶匙"), Ingredient("食用油", 1, "汤匙")
        ],
        steps: [
            "西兰花切成小朵，洗净沥水。蒜切成末。",
            "水烧开，加少许盐和几滴油，放入西兰花焯 1 分钟，捞出沥干。",
            "热锅倒油，小火把蒜末炒至微黄。",
            "倒入西兰花，加蚝油和剩余的盐，大火翻炒 1 分钟出锅。"
        ])

    static let diSanXian = Recipe(
        id: "di-san-xian", name: "地三鲜", category: .veggie,
        summary: "土豆、茄子和青椒，经典东北味。", minutes: 30, difficulty: "中等", servings: 3,
        base: Food.sauce,
        toppings: [Topping(.chunk, Food.potato, 10, 0.25), Topping(.chunk, Food.eggplant, 9, 0.24),
                   Topping(.sliver, Food.scallion, 9, 0.28)],
        ingredients: [
            Ingredient("土豆", 1, "个"), Ingredient("长茄子", 1, "根"), Ingredient("青椒", 2, "个"),
            Ingredient("蒜", 4, "瓣"), Ingredient("生抽", 2, "汤匙"), Ingredient("白糖", 1, "茶匙"),
            Ingredient("淀粉", 1, "汤匙"), Ingredient("盐"), Ingredient("食用油")
        ],
        steps: [
            "土豆去皮切滚刀块，茄子切块，青椒掰成片，蒜切末。",
            "茄子撒上一半淀粉拌匀，可以减少吸油。",
            "锅中多放些油，土豆煎至金黄熟透，盛出。再将茄子煎软，盛出。",
            "生抽、白糖、剩余淀粉和半碗清水调成料汁。",
            "锅留底油炒香蒜末，放入青椒翻炒片刻，再倒回土豆和茄子。",
            "淋入料汁，大火翻匀至浓稠，尝味后加盐出锅。"
        ])

    static let ribSoup = Recipe(
        id: "rib-soup", name: "冬瓜排骨汤", category: .soup,
        summary: "汤清味鲜，冬瓜软糯，清润不腻。", minutes: 80, difficulty: "简单", servings: 4,
        base: Food.broth,
        toppings: [Topping(.chunk, Food.melon, 10, 0.27), Topping(.chunk, Food.chicken, 6, 0.26),
                   Topping(.round, Food.scallion, 11, 0.07)],
        ingredients: [
            Ingredient("排骨", 500, "克"), Ingredient("冬瓜", 500, "克"), Ingredient("生姜", 4, "片"),
            Ingredient("料酒", 1, "汤匙"), Ingredient("小葱", 1, "根"), Ingredient("盐", 1.5, "茶匙")
        ],
        steps: [
            "排骨冷水下锅，加料酒煮开，撇去浮沫后捞出洗净。",
            "排骨和姜片放入汤锅，加约 1.5 升热水，煮开后转小火炖 50 分钟。",
            "冬瓜去皮去瓤，切成厚块，放入锅中继续煮 15 分钟，至边缘透明。",
            "加盐调味，撒上葱花。"
        ])

    static let seaweedSoup = Recipe(
        id: "seaweed-soup", name: "紫菜蛋花汤", category: .soup,
        summary: "蛋花轻盈，最省事的一碗热汤。", minutes: 8, difficulty: "简单", servings: 2,
        base: Food.broth,
        toppings: [Topping(.sliver, Food.egg, 14, 0.34), Topping(.chunk, Food.seaweed, 9, 0.21),
                   Topping(.round, Food.scallion, 11, 0.07)],
        ingredients: [
            Ingredient("干紫菜", 5, "克"), Ingredient("鸡蛋", 1, "个"), Ingredient("虾皮", 1, "汤匙"),
            Ingredient("小葱", 1, "根"), Ingredient("香油", 1, "茶匙"), Ingredient("盐", 0.5, "茶匙")
        ],
        steps: [
            "紫菜撕成小片，小葱切葱花，鸡蛋打散。",
            "锅中加约 600 毫升清水和虾皮，煮开后放入紫菜，煮 1 分钟。",
            "转小火，沿锅边缓缓淋入蛋液，停几秒再轻轻推开。",
            "加盐和香油，撒上葱花，关火。"
        ])

    static let scallionNoodles = Recipe(
        id: "scallion-noodles", name: "葱油拌面", category: .staple,
        summary: "焦香小葱配浓郁酱汁，每根面都有味。", minutes: 20, difficulty: "简单", servings: 2,
        base: Color(red: 0.70, green: 0.44, blue: 0.18),
        toppings: [Topping(.strand, Food.noodle, 20, 0.9), Topping(.sliver, Food.scallion, 9, 0.30)],
        ingredients: [
            Ingredient("细面条", 200, "克"), Ingredient("小葱", 100, "克"), Ingredient("生抽", 3, "汤匙"),
            Ingredient("老抽", 1, "汤匙"), Ingredient("白糖", 1, "汤匙"), Ingredient("食用油", 5, "汤匙")
        ],
        steps: [
            "小葱洗净，彻底擦干水分，切成 5 厘米的长段。",
            "冷锅倒油，放入葱段，小火慢炸约 10 分钟，至葱段焦黄。",
            "夹出葱段。油锅离火稍凉，加入生抽、老抽和白糖，小火搅至糖融化。",
            "面条煮熟，捞出沥干。",
            "淋上葱油酱汁，放上炸葱段，趁热拌匀。"
        ])

    static let friedRice = Recipe(
        id: "yangzhou-rice", name: "扬州炒饭", category: .staple,
        summary: "粒粒分明，虾仁和火腿添足鲜味。", minutes: 20, difficulty: "中等", servings: 2,
        base: Food.rice,
        toppings: [Topping(.sliver, Color.white, 34, 0.12), Topping(.chunk, Food.egg, 10, 0.14),
                   Topping(.round, Food.shrimp, 8, 0.17), Topping(.round, Food.scallion, 15, 0.08)],
        ingredients: [
            Ingredient("隔夜米饭", 400, "克"), Ingredient("鸡蛋", 2, "个"), Ingredient("虾仁", 100, "克"),
            Ingredient("火腿", 50, "克"), Ingredient("青豆", 50, "克"), Ingredient("小葱", 2, "根"),
            Ingredient("盐", 1, "茶匙"), Ingredient("食用油", 2, "汤匙")
        ],
        steps: [
            "火腿切丁，青豆焯熟，小葱切葱花，米饭提前拨散。",
            "热锅倒一半油，将虾仁炒至变色熟透，盛出备用。",
            "倒入剩余的油和打散的鸡蛋，炒至半凝固时放入米饭。",
            "大火翻炒，把米饭炒散、炒热。",
            "加入虾仁、火腿、青豆和盐，翻炒 2 分钟，撒葱花出锅。"
        ])

    static let mangoSago = Recipe(
        id: "mango-sago", name: "芒果西米露", category: .dessert,
        summary: "椰香浓郁，冰镇后更清爽。", minutes: 35, difficulty: "简单", servings: 3,
        base: Color(red: 1.0, green: 0.86, blue: 0.50),
        toppings: [Topping(.round, Food.milk, 26, 0.09), Topping(.chunk, Food.mango, 12, 0.23)],
        ingredients: [
            Ingredient("芒果", 2, "个"), Ingredient("西米", 80, "克"), Ingredient("椰浆", 200, "毫升"),
            Ingredient("牛奶", 150, "毫升"), Ingredient("白糖", 25, "克")
        ],
        steps: [
            "水烧开后放入西米，中火煮约 12 分钟，期间不断搅拌。",
            "西米只剩一点白芯时关火，加盖焖 10 分钟至透明。",
            "捞出西米，用凉水冲去黏液，沥干。",
            "牛奶加白糖加热至糖融化，放凉后混入椰浆。",
            "芒果切丁，一半与椰奶打成奶昔，一半留作配料。",
            "将西米、芒果奶昔和芒果丁装碗，冷藏后食用。"
        ])

    static let milkPudding = Recipe(
        id: "milk-pudding", name: "红豆双皮奶", category: .dessert,
        summary: "奶香细滑，铺一勺绵甜红豆。", minutes: 45, difficulty: "进阶", servings: 2,
        base: Food.milk,
        toppings: [Topping(.round, Food.redBean, 15, 0.13)],
        ingredients: [
            Ingredient("全脂牛奶", 400, "毫升"), Ingredient("蛋清", 2, "个"), Ingredient("白糖", 25, "克"),
            Ingredient("蜜红豆", 60, "克")
        ],
        steps: [
            "牛奶小火加热至边缘冒小泡，不要煮沸，倒入碗中，放凉至表面结出奶皮。",
            "沿碗边划开奶皮，缓缓倒出牛奶，碗底留少许，让奶皮留在碗中。",
            "蛋清加白糖轻轻搅匀，混入牛奶，过筛两次。",
            "沿碗边慢慢倒回奶液，让奶皮重新浮起。",
            "盖上耐热盖子，水开后中小火蒸 12 分钟，关火焖 5 分钟。",
            "放上蜜红豆，温热或冷藏后食用。"
        ])
}
