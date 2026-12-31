import SwiftUI

struct RecipeDetailView: View {
    let recipe: Recipe

    @Environment(\.colorScheme) private var scheme
    @AppStorage("favoriteRecipes") private var favorites = "[]"
    @AppStorage("checkedIngredients") private var checked = "[]"
    @State private var servings: Int
    @State private var doneSteps: Set<Int> = []

    init(recipe: Recipe) {
        self.recipe = recipe
        _servings = State(initialValue: recipe.servings)
    }

    private var isFavorite: Bool { IDSet.decode(favorites).contains(recipe.id) }
    private var scale: Double { Double(servings) / Double(recipe.servings) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                header
                ingredientSection
                    .padding(.horizontal, 16)
                stepSection
                    .padding(.horizontal, 16)
            }
            .padding(.bottom, 32)
        }
        .background(Theme.page(scheme).ignoresSafeArea())
        .navigationTitle(recipe.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    favorites = IDSet.toggling(recipe.id, in: favorites)
                } label: {
                    Image(systemName: isFavorite ? "heart.fill" : "heart")
                        .foregroundStyle(isFavorite ? Color.red : Color.primary)
                }
                .accessibilityLabel(isFavorite ? "Remove from favorites" : "Add to favorites")
            }
        }
    }

    private var header: some View {
        let dishSize = 240.0 // @tune 160...320 step 10
        return VStack(spacing: 16) {
            DishArt(recipe: recipe)
                .frame(width: dishSize, height: dishSize)
            VStack(spacing: 6) {
                Text(recipe.name)
                    .font(.largeTitle.bold())
                Text(recipe.summary)
                    .font(.body)
                    .multilineTextAlignment(.center)
            }
            HStack(spacing: 20) {
                Label("\(recipe.minutes) min", systemImage: "clock")
                Label(recipe.difficulty, systemImage: "flame")
                Label(recipe.category.rawValue, systemImage: "fork.knife")
            }
            .font(.subheadline.weight(.medium))
        }
        .foregroundStyle(Color.white)
        .padding(.horizontal, 16)
        .padding(.vertical, 24)
        .frame(maxWidth: .infinity)
        .background(recipe.category.color)
    }

    private var ingredientSection: some View {
        let checkedIDs = IDSet.decode(checked)
        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Ingredients")
                    .font(.title2.bold())
                Spacer()
                servingButton("minus", label: "One serving less", enabled: servings > 1) { servings -= 1 }
                Text("\(servings == 1 ? "1 serving" : "\(servings) servings")")
                    .font(.subheadline.weight(.semibold))
                    .monospacedDigit()
                    .frame(minWidth: 52)
                servingButton("plus", label: "One serving more", enabled: servings < 12) { servings += 1 }
            }
            VStack(spacing: 0) {
                ForEach(recipe.ingredients.indices, id: \.self) { index in
                    if index > 0 {
                        Divider().padding(.leading, 50)
                    }
                    ingredientRow(index, isChecked: checkedIDs.contains(ingredientID(index)))
                }
            }
            .background(Theme.card(scheme), in: RoundedRectangle(cornerRadius: 18))
        }
    }

    private func ingredientID(_ index: Int) -> String {
        "\(recipe.id)/\(index)"
    }

    private func servingButton(_ icon: String, label: String, enabled: Bool,
                               action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.body.weight(.semibold))
                .foregroundStyle(Color.primary)
                .frame(width: 44, height: 44)
                .background(Theme.card(scheme), in: Circle())
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .opacity(enabled ? 1 : 0.4)
        .accessibilityLabel(label)
    }

    private func ingredientRow(_ index: Int, isChecked: Bool) -> some View {
        let item = recipe.ingredients[index]
        return Button {
            checked = IDSet.toggling(ingredientID(index), in: checked)
        } label: {
            HStack(spacing: 12) {
                Image(systemName: isChecked ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(isChecked ? recipe.category.color : Color.secondary)
                    .frame(width: 24)
                Text(item.name)
                    .strikethrough(isChecked)
                    .foregroundStyle(isChecked ? Color.secondary : Color.primary)
                Spacer()
                Text(item.text(scale: scale))
                    .monospacedDigit()
                    .foregroundStyle(Color.secondary)
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isChecked ? [.isSelected] : [])
    }

    private var stepSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Steps")
                    .font(.title2.bold())
                Spacer()
                Text("\(doneSteps.count) of \(recipe.steps.count) done")
                    .font(.subheadline)
                    .monospacedDigit()
                    .foregroundStyle(Color.secondary)
            }
            ForEach(recipe.steps.indices, id: \.self) { index in
                stepRow(index)
            }
        }
    }

    private func stepRow(_ index: Int) -> some View {
        let done = doneSteps.contains(index)
        return Button {
            withAnimation(.snappy) {
                if done {
                    doneSteps.remove(index)
                } else {
                    doneSteps.insert(index)
                }
            }
        } label: {
            HStack(alignment: .top, spacing: 14) {
                ZStack {
                    Circle().fill(recipe.category.color)
                    if done {
                        Image(systemName: "checkmark")
                    } else {
                        Text("\(index + 1)")
                    }
                }
                .font(.subheadline.bold())
                .foregroundStyle(Color.white)
                .frame(width: 32, height: 32)
                Text(recipe.steps[index])
                    .font(.body)
                    .lineSpacing(5)
                    .multilineTextAlignment(.leading)
                    .foregroundStyle(Color.primary)
                    .padding(.top, 4)
                Spacer(minLength: 0)
            }
            .padding(14)
            .background(Theme.card(scheme), in: RoundedRectangle(cornerRadius: 18))
            .opacity(done ? 0.55 : 1)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(done ? [.isSelected] : [])
    }
}
