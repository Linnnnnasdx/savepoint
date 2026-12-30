import SwiftUI

struct ContentView: View {
    @Environment(AppStore.self) private var appStore

    var body: some View {
        TabView {
            DashboardView()
                .tabItem {
                    Label("總覽", systemImage: "chart.bar.doc.horizontal")
                }

            LibraryView()
                .tabItem {
                    Label("遊戲庫", systemImage: "square.grid.2x2")
                }

            SettingsView()
                .tabItem {
                    Label("設定", systemImage: "gearshape")
                }
        }
        .task {
            await appStore.loadInitialData()
        }
        .alert(
            "連線或同步提示",
            isPresented: Binding(
                get: { appStore.errorMessage != nil },
                set: { if !$0 { appStore.errorMessage = nil } }
            )
        ) {
            Button("確定", role: .cancel) {
                appStore.errorMessage = nil
            }
        } message: {
            Text(appStore.errorMessage ?? "")
        }
    }
}
