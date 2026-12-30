import SwiftUI

@main
struct SavepointApp: App {
    @State private var appStore = AppStore()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environment(appStore)
                .preferredColorScheme(.dark)
        }
    }
}
