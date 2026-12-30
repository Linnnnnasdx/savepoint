import SwiftUI

struct OfflineBanner: View {
    var message: String = "離線瀏覽模式：目前顯示本機快取資料"

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "wifi.slash")
                .font(.caption.weight(.semibold))
            Text(message)
                .font(.caption)
            Spacer()
        }
        .foregroundStyle(Color(red: 0.98, green: 0.78, blue: 0.32))
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(Color(red: 0.98, green: 0.78, blue: 0.32).opacity(0.14), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }
}
