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
        id: "tomato-egg", name: "Tomato & Eggs", category: .home,
        summary: "Sweet, tangy and saucy. Best over rice.", minutes: 15, difficulty: "Easy", servings: 2,
        base: Food.tomato,
        toppings: [Topping(.chunk, Food.egg, 13, 0.24), Topping(.round, Food.scallion, 12, 0.07)],
        ingredients: [
            Ingredient("Tomatoes", 2, ""), Ingredient("Eggs", 3, ""), Ingredient("Scallions", 1, ""),
            Ingredient("Sugar", 1, "tsp"), Ingredient("Salt", 0.5, "tsp"), Ingredient("Cooking oil", 2, "tbsp")
        ],
        steps: [
            "Cut the tomatoes into chunks and slice the scallion. Beat the eggs well with a pinch of salt.",
            "Heat half the oil and pour in the eggs. Once set, break into large pieces and set aside.",
            "Add the remaining oil and cook the tomatoes over medium heat for about 3 minutes, until soft and juicy.",
            "Season with the sugar and remaining salt, then fold the eggs back in.",
            "Let the eggs soak up the sauce for 30 seconds. Top with scallion and serve."
        ])

    static let braisedPork = Recipe(
        id: "braised-pork", name: "Braised Pork Belly", category: .home,
        summary: "Slowly simmered until it melts in your mouth.", minutes: 90, difficulty: "Medium", servings: 4,
        base: Food.sauce,
        toppings: [Topping(.chunk, Food.meat, 14, 0.27), Topping(.round, Food.scallion, 9, 0.07)],
        ingredients: [
            Ingredient("Pork belly", 600, "g"), Ingredient("Rock sugar", 30, "g"), Ingredient("Ginger", 4, "slices"),
            Ingredient("Scallions", 2, ""), Ingredient("Star anise", 2, ""), Ingredient("Shaoxing wine", 2, "tbsp"),
            Ingredient("Light soy sauce", 2, "tbsp"), Ingredient("Dark soy sauce", 1, "tbsp"), Ingredient("Salt")
        ],
        steps: [
            "Cut the pork into 3 cm cubes. Bring to a boil from cold water, skim, then rinse in warm water and drain.",
            "Melt the rock sugar in a little oil over low heat until amber.",
            "Add the pork at once and stir until every piece is coated.",
            "Add the ginger, scallions, star anise, wine and both soy sauces. Stir until fragrant.",
            "Cover the pork with hot water, bring to a boil, then simmer with the lid on for 60 minutes.",
            "Salt to taste and reduce over high heat until thick and glossy."
        ])

    static let kungPao = Recipe(
        id: "kung-pao", name: "Kung Pao Chicken", category: .home,
        summary: "Tender chicken and crunchy peanuts in a sweet, smoky chili sauce.", minutes: 25, difficulty: "Medium", servings: 2,
        base: Food.sauce,
        toppings: [Topping(.chunk, Food.chicken, 14, 0.21), Topping(.sliver, Food.chili, 8, 0.24),
                   Topping(.round, Food.peanut, 13, 0.09), Topping(.round, Food.scallion, 9, 0.09)],
        ingredients: [
            Ingredient("Chicken thigh", 300, "g"), Ingredient("Roasted peanuts", 50, "g"), Ingredient("Dried chilies", 8, ""),
            Ingredient("Sichuan pepper", 1, "tsp"), Ingredient("Leek", 1, ""), Ingredient("Garlic", 3, "cloves"),
            Ingredient("Light soy sauce", 2, "tbsp"), Ingredient("Black vinegar", 1.5, "tbsp"), Ingredient("Sugar", 1.5, "tbsp"),
            Ingredient("Cornstarch", 2, "tsp"), Ingredient("Cooking oil", 2, "tbsp")
        ],
        steps: [
            "Dice the chicken. Mix with half the soy sauce and half the cornstarch and rest for 10 minutes.",
            "Stir the remaining soy sauce and cornstarch with the vinegar, sugar and 2 tbsp water. Chop the leek and slice the garlic.",
            "Heat the oil and toast the Sichuan pepper and chilies over low heat until the chilies turn reddish brown.",
            "Turn the heat up, add the chicken and stir-fry until cooked through.",
            "Add the leek and garlic. Stir the sauce again, pour it in and toss until thick.",
            "Turn off the heat, mix in the peanuts and serve at once."
        ])

    static let mapoTofu = Recipe(
        id: "mapo-tofu", name: "Mapo Tofu", category: .home,
        summary: "Hot, numbing and savory. Have plenty of rice ready.", minutes: 20, difficulty: "Medium", servings: 2,
        base: Food.chili,
        toppings: [Topping(.chunk, Food.tofu, 15, 0.22), Topping(.round, Food.meat, 18, 0.07),
                   Topping(.round, Food.scallion, 12, 0.07)],
        ingredients: [
            Ingredient("Soft tofu", 400, "g"), Ingredient("Ground beef", 80, "g"), Ingredient("Chili bean paste", 1.5, "tbsp"),
            Ingredient("Garlic", 3, "cloves"), Ingredient("Light soy sauce", 1, "tbsp"), Ingredient("Cornstarch", 1, "tbsp"),
            Ingredient("Ground Sichuan pepper", 1, "tsp"), Ingredient("Scallions", 1, ""), Ingredient("Cooking oil", 2, "tbsp")
        ],
        steps: [
            "Cut the tofu into 2 cm cubes. Soak in hot, lightly salted water for 5 minutes, then drain.",
            "Heat the oil and fry the beef until crisp.",
            "Lower the heat, add the bean paste and chopped garlic and fry until the oil turns red.",
            "Add about 200 ml hot water and the soy sauce. Once boiling, add the tofu and simmer for 5 minutes.",
            "Mix the cornstarch with water and add it in two rounds, gently pushing the tofu until the sauce thickens.",
            "Serve topped with Sichuan pepper and sliced scallion."
        ])

    static let broccoli = Recipe(
        id: "garlic-broccoli", name: "Garlic Broccoli", category: .veggie,
        summary: "Fresh, crisp and on the table in ten minutes.", minutes: 10, difficulty: "Easy", servings: 2,
        base: Color(red: 0.60, green: 0.74, blue: 0.40),
        toppings: [Topping(.round, Food.broccoli, 16, 0.27), Topping(.chunk, Food.tofu, 16, 0.06)],
        ingredients: [
            Ingredient("Broccoli", 1, ""), Ingredient("Garlic", 5, "cloves"), Ingredient("Oyster sauce", 1, "tbsp"),
            Ingredient("Salt", 0.5, "tsp"), Ingredient("Cooking oil", 1, "tbsp")
        ],
        steps: [
            "Cut the broccoli into florets, wash and drain. Chop the garlic.",
            "Boil water with a little salt and oil. Blanch the broccoli for 1 minute and drain.",
            "Heat the oil and cook the garlic over low heat until pale gold.",
            "Add the broccoli, oyster sauce and remaining salt. Stir-fry over high heat for 1 minute."
        ])

    static let diSanXian = Recipe(
        id: "di-san-xian", name: "Potato & Eggplant", category: .veggie,
        summary: "Potato, eggplant and pepper, a northeastern classic.", minutes: 30, difficulty: "Medium", servings: 3,
        base: Food.sauce,
        toppings: [Topping(.chunk, Food.potato, 10, 0.25), Topping(.chunk, Food.eggplant, 9, 0.24),
                   Topping(.sliver, Food.scallion, 9, 0.28)],
        ingredients: [
            Ingredient("Potato", 1, ""), Ingredient("Long eggplant", 1, ""), Ingredient("Green peppers", 2, ""),
            Ingredient("Garlic", 4, "cloves"), Ingredient("Light soy sauce", 2, "tbsp"), Ingredient("Sugar", 1, "tsp"),
            Ingredient("Cornstarch", 1, "tbsp"), Ingredient("Salt"), Ingredient("Cooking oil")
        ],
        steps: [
            "Peel the potato and cut it and the eggplant into chunks. Tear the peppers into pieces and chop the garlic.",
            "Toss the eggplant with half the cornstarch so it takes up less oil.",
            "Fry the potato in plenty of oil until golden and cooked. Remove, then fry the eggplant until soft.",
            "Mix the soy sauce, sugar and remaining cornstarch with half a bowl of water.",
            "Fry the garlic in the remaining oil, add the peppers, then return the potato and eggplant.",
            "Pour in the sauce and toss over high heat until thick. Salt to taste."
        ])

    static let ribSoup = Recipe(
        id: "rib-soup", name: "Rib & Melon Soup", category: .soup,
        summary: "A clear, light broth with tender winter melon.", minutes: 80, difficulty: "Easy", servings: 4,
        base: Food.broth,
        toppings: [Topping(.chunk, Food.melon, 10, 0.27), Topping(.chunk, Food.chicken, 6, 0.26),
                   Topping(.round, Food.scallion, 11, 0.07)],
        ingredients: [
            Ingredient("Pork ribs", 500, "g"), Ingredient("Winter melon", 500, "g"), Ingredient("Ginger", 4, "slices"),
            Ingredient("Shaoxing wine", 1, "tbsp"), Ingredient("Scallions", 1, ""), Ingredient("Salt", 1.5, "tsp")
        ],
        steps: [
            "Bring the ribs and wine to a boil from cold water. Skim, drain and rinse.",
            "Put the ribs and ginger in a pot with about 1.5 liters of hot water. Boil, then simmer for 50 minutes.",
            "Peel and seed the melon and cut into thick pieces. Add and cook for 15 minutes, until clear at the edges.",
            "Season with salt and top with sliced scallion."
        ])

    static let seaweedSoup = Recipe(
        id: "seaweed-soup", name: "Seaweed Egg Soup", category: .soup,
        summary: "Light ribbons of egg in the easiest hot soup.", minutes: 8, difficulty: "Easy", servings: 2,
        base: Food.broth,
        toppings: [Topping(.sliver, Food.egg, 14, 0.34), Topping(.chunk, Food.seaweed, 9, 0.21),
                   Topping(.round, Food.scallion, 11, 0.07)],
        ingredients: [
            Ingredient("Dried seaweed", 5, "g"), Ingredient("Eggs", 1, ""), Ingredient("Dried shrimp", 1, "tbsp"),
            Ingredient("Scallions", 1, ""), Ingredient("Sesame oil", 1, "tsp"), Ingredient("Salt", 0.5, "tsp")
        ],
        steps: [
            "Tear the seaweed, slice the scallion and beat the egg.",
            "Bring about 600 ml water and the shrimp to a boil. Add the seaweed and cook for 1 minute.",
            "Lower the heat and slowly pour in the egg around the edge. Wait a few seconds, then stir gently.",
            "Add the salt and sesame oil, top with scallion and turn off the heat."
        ])

    static let scallionNoodles = Recipe(
        id: "scallion-noodles", name: "Scallion Noodles", category: .staple,
        summary: "Crisp scallions and a rich sauce on every noodle.", minutes: 20, difficulty: "Easy", servings: 2,
        base: Color(red: 0.70, green: 0.44, blue: 0.18),
        toppings: [Topping(.strand, Food.noodle, 20, 0.9), Topping(.sliver, Food.scallion, 9, 0.30)],
        ingredients: [
            Ingredient("Thin noodles", 200, "g"), Ingredient("Scallions", 100, "g"), Ingredient("Light soy sauce", 3, "tbsp"),
            Ingredient("Dark soy sauce", 1, "tbsp"), Ingredient("Sugar", 1, "tbsp"), Ingredient("Cooking oil", 5, "tbsp")
        ],
        steps: [
            "Wash the scallions, dry them completely and cut into 5 cm lengths.",
            "Start the scallions in cold oil and fry over low heat for about 10 minutes, until browned.",
            "Remove the scallions. Let the oil cool a little off the heat, then stir in both soy sauces and the sugar over low heat until dissolved.",
            "Cook and drain the noodles.",
            "Pour over the sauce, add the fried scallions and mix while hot."
        ])

    static let friedRice = Recipe(
        id: "yangzhou-rice", name: "Yangzhou Fried Rice", category: .staple,
        summary: "Loose, fluffy rice with shrimp and ham.", minutes: 20, difficulty: "Medium", servings: 2,
        base: Food.rice,
        toppings: [Topping(.sliver, Color.white, 34, 0.12), Topping(.chunk, Food.egg, 10, 0.14),
                   Topping(.round, Food.shrimp, 8, 0.17), Topping(.round, Food.scallion, 15, 0.08)],
        ingredients: [
            Ingredient("Day-old rice", 400, "g"), Ingredient("Eggs", 2, ""), Ingredient("Peeled shrimp", 100, "g"),
            Ingredient("Ham", 50, "g"), Ingredient("Green peas", 50, "g"), Ingredient("Scallions", 2, ""),
            Ingredient("Salt", 1, "tsp"), Ingredient("Cooking oil", 2, "tbsp")
        ],
        steps: [
            "Dice the ham, blanch the peas, slice the scallions and loosen the rice.",
            "Heat half the oil, cook the shrimp through and set aside.",
            "Add the remaining oil and the beaten eggs. When half set, add the rice.",
            "Stir-fry over high heat until the rice is loose and hot.",
            "Add the shrimp, ham, peas and salt. Cook for 2 minutes and top with scallion."
        ])

    static let mangoSago = Recipe(
        id: "mango-sago", name: "Mango Sago", category: .dessert,
        summary: "Rich with coconut and even better chilled.", minutes: 35, difficulty: "Easy", servings: 3,
        base: Color(red: 1.0, green: 0.86, blue: 0.50),
        toppings: [Topping(.round, Food.milk, 26, 0.09), Topping(.chunk, Food.mango, 12, 0.23)],
        ingredients: [
            Ingredient("Mangoes", 2, ""), Ingredient("Sago pearls", 80, "g"), Ingredient("Coconut milk", 200, "ml"),
            Ingredient("Milk", 150, "ml"), Ingredient("Sugar", 25, "g")
        ],
        steps: [
            "Add the sago to boiling water and cook over medium heat for about 12 minutes, stirring often.",
            "When only a small white center remains, turn off the heat, cover and rest for 10 minutes until clear.",
            "Drain the sago, rinse in cold water and drain again.",
            "Warm the milk and sugar until dissolved. Cool, then add the coconut milk.",
            "Dice the mangoes. Blend half with the coconut mixture and keep the rest for topping.",
            "Combine the sago, mango cream and diced mango in bowls and chill."
        ])

    static let milkPudding = Recipe(
        id: "milk-pudding", name: "Red Bean Milk Pudding", category: .dessert,
        summary: "Silky milk custard with a spoonful of sweet red beans.", minutes: 45, difficulty: "Advanced", servings: 2,
        base: Food.milk,
        toppings: [Topping(.round, Food.redBean, 15, 0.13)],
        ingredients: [
            Ingredient("Whole milk", 400, "ml"), Ingredient("Egg whites", 2, ""), Ingredient("Sugar", 25, "g"),
            Ingredient("Sweet red beans", 60, "g")
        ],
        steps: [
            "Heat the milk gently until small bubbles form at the edge. Do not boil. Pour into bowls and cool until a skin forms.",
            "Cut the skin along the edge and slowly pour out the milk, leaving the skin and a little milk in the bowl.",
            "Gently stir the egg whites with the sugar, add the milk and strain twice.",
            "Pour the mixture back slowly along the edge so the skin floats up.",
            "Cover with a heatproof lid and steam over medium-low heat for 12 minutes. Rest for 5 minutes off the heat.",
            "Top with the red beans. Serve warm or chilled."
        ])
}
