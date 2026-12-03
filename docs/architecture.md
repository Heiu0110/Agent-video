# Kiến trúc Agent-video

R00.1 cung cấp entry point Remotion, một composition mẫu và các lệnh kiểm tra cục bộ. Bảng dưới đây là phương án phân vai S01–S07 cho các milestone sau.

| Giai đoạn | Trách nhiệm dự kiến | Đầu ra dự kiến |
| --- | --- | --- |
| S01 | Tiếp nhận brief và thông số video | Brief đã chuẩn hóa |
| S02 | Viết kịch bản và chia cảnh | Kịch bản với ID cảnh ổn định |
| S03 | Lập storyboard và thời lượng | Danh sách cảnh và mốc thời gian |
| S04 | Chuẩn bị hình ảnh, video, giọng đọc và nhạc | Danh mục tài nguyên theo ID cảnh |
| S05 | Ghép timeline và tạo props cho Remotion | Timeline theo frame và props đã kiểm tra |
| S06 | Xem trước trong Studio và render | MP4 và thông số render |
| S07 | Kiểm tra chất lượng và bàn giao | Video đã duyệt và danh sách kết quả kiểm tra |

Mỗi bước dự kiến nhận đầu vào và trả đầu ra có kiểu rõ ràng. Dữ liệu trung gian nên có phiên bản schema để một lần chạy lại có thể dùng đầu ra đã xác minh. Đến S05, timeline dùng frame nguyên và FPS của composition. Tích hợp dịch vụ bên ngoài nằm ở bước chuẩn bị dữ liệu hoặc tài nguyên. Composition đọc props và tài nguyên đã chuẩn bị để kết quả có thể tái lập.

GitHub đồng bộ mã nguồn, cấu hình, tài liệu và lockfile giữa các máy. Dependency đã cài, cache, tài nguyên cục bộ có thông tin nhạy cảm và video render được quản lý ngoài Git.
