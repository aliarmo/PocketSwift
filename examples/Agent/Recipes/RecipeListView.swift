import SwiftUI

struct RecipeListView: View {
    @Environment(\.colorScheme) private var scheme
    @AppStorage("favoriteRecipes") private var favorites = "[]"
    @State private var category: RecipeCategory?
    @State private var favoritesOnly = false
    @State private var query = ""

    private var results: [Recipe] {
        let saved = IDSet.decode(favorites)
        let keyword = query.trimmingCharacters(in: .whitespaces)
        return RecipeData.all.filter { recipe in
            if let category, recipe.category != category { return false }
            if favoritesOnly && !saved.contains(recipe.id) { return false }
            if keyword.isEmpty { return true }
            return recipe.name.contains(keyword) || recipe.ingredients.contains { $0.name.contains(keyword) }
        }
    }

    var body: some View {
        let spacing = 14.0 // @tune 8...24 step 2
        let cornerRadius = 20.0 // @tune 0...36 step 2

        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    categoryBar
                    if results.isEmpty {
                        emptyState
                    } else {
                        LazyVGrid(columns: [GridItem(.flexible(), spacing: spacing), GridItem(.flexible())],
                                  spacing: spacing) {
                            ForEach(results) { recipe in
                                card(recipe, cornerRadius: cornerRadius)
                            }
                        }
                        .padding(.horizontal, 16)
                    }
                }
                .padding(.bottom, 24)
            }
            .background(Theme.page(scheme).ignoresSafeArea())
            .navigationTitle("今天吃什么")
            .searchable(text: $query, prompt: "搜索菜名或食材")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        withAnimation { favoritesOnly.toggle() }
                    } label: {
                        Image(systemName: favoritesOnly ? "heart.fill" : "heart")
                            .foregroundStyle(favoritesOnly ? Color.red : Color.primary)
                    }
                    .accessibilityLabel(favoritesOnly ? "显示全部菜谱" : "只看收藏")
                }
            }
            .navigationDestination(for: String.self) { id in
                if let recipe = RecipeData.all.first(where: { $0.id == id }) {
                    RecipeDetailView(recipe: recipe)
                }
            }
        }
    }

    private var categoryBar: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                chip("全部", color: Color(red: 0.24, green: 0.32, blue: 0.34), selected: category == nil) {
                    category = nil
                }
                ForEach(RecipeCategory.allCases) { item in
                    chip(item.rawValue, color: item.color, selected: category == item) {
                        category = item
                    }
                }
            }
            .padding(.horizontal, 16)
        }
        .scrollIndicators(.hidden)
    }

    private func chip(_ title: String, color: Color, selected: Bool, action: @escaping () -> Void) -> some View {
        Button {
            withAnimation(.snappy) { action() }
        } label: {
            Text(title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(selected ? Color.white : Color.primary)
                .padding(.horizontal, 16)
                .frame(minHeight: 44)
                .background(selected ? color : Theme.card(scheme), in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? [.isSelected] : [])
    }

    private func card(_ recipe: Recipe, cornerRadius: Double) -> some View {
        let isFavorite = IDSet.decode(favorites).contains(recipe.id)
        return NavigationLink(value: recipe.id) {
            VStack(alignment: .leading, spacing: 0) {
                DishArt(recipe: recipe)
                    .padding(.horizontal, 14)
                    .padding(.top, 26)
                    .padding(.bottom, 12)
                    .frame(maxWidth: .infinity)
                    .background(recipe.category.color)
                VStack(alignment: .leading, spacing: 4) {
                    Text(recipe.name)
                        .font(.headline)
                        .foregroundStyle(Color.primary)
                        .lineLimit(1)
                    Text("\(recipe.minutes) 分钟，\(recipe.difficulty)")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                        .lineLimit(1)
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .background(Theme.card(scheme))
            .clipShape(RoundedRectangle(cornerRadius: cornerRadius))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .overlay(alignment: .topTrailing) {
            Button {
                favorites = IDSet.toggling(recipe.id, in: favorites)
            } label: {
                Image(systemName: isFavorite ? "heart.fill" : "heart")
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Color.white)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(isFavorite ? "取消收藏\(recipe.name)" : "收藏\(recipe.name)")
        }
    }

    private var emptyState: some View {
        VStack(spacing: 12) {
            Image(systemName: favoritesOnly ? "heart" : "magnifyingglass")
                .font(.largeTitle)
                .foregroundStyle(Color.secondary)
            Text(favoritesOnly ? "这里还没有收藏的菜谱" : "没有找到菜谱")
                .font(.headline)
            Text(favoritesOnly ? "点卡片右上角的心形即可收藏。" : "换个菜名、食材或分类试试。")
                .font(.subheadline)
                .foregroundStyle(Color.secondary)
            Button("显示全部菜谱") {
                withAnimation {
                    category = nil
                    favoritesOnly = false
                    query = ""
                }
            }
            .frame(minHeight: 44)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 60)
        .padding(.horizontal, 24)
    }
}

#Preview {
    RecipeListView()
}
