# STATUS.md – EduNext Auto (trước đây: Super Creek hỗ trợ học tập, EduNext THPT AI)
Bản hiện tại: v2.4.1 | Cập nhật: 09/12/2026

## Lịch sử cập nhật

### v2.4.1
- Đổi tên extension thành "EduNext Auto" (manifest, tiêu đề popup, log khởi động). Logic giữ nguyên v2.4.0.
### v2.4.0
- Nhãn bài gọn: bỏ phần tiến độ "0/3 ..." dính cuối tên, thêm khoảng trắng sau số thứ tự ("01Bài 1" → "01 Bài 1"). Tên môn/bài dài tự xuống tối đa 2 dòng (rê chuột xem đủ), hàng bài thấp hơn.
- Khung: popup tự thu nhỏ cho vừa khi bị cắt (trình duyệt/Windows phóng to), hết thanh cuộn ngang. Thêm nút "Cửa sổ lớn" (popup.html?big=1, 1000x800, tự phóng theo cửa sổ); popup tìm tab EduNext đang xem kể cả khi mở ở cửa sổ riêng.
- Ảnh nền chỉnh được: phóng to 100–300%, vị trí ngang/dọc, nút "Đặt lại vị trí" (bgScale, bgX, bgY).
- Hướng dẫn cập nhật mục ảnh nền và cửa sổ lớn.
- Chưa thử trong Chrome thật: cửa sổ lớn (chrome.windows.create) và nhận tab từ cửa sổ riêng; nhãn bài đã đọc từ trang thật (đã thấy "01Bài 1 - ...0/3 ..." trong ảnh chụp của bạn).
### v2.3.0
- Chỉ còn Google Gemini: bỏ OpenAI/Qwen khỏi popup và background. Model mặc định đổi gemini-2.5-flash-lite → gemini-3.5-flash-lite; model 2.5 đã lưu tự chuyển sang 3.5. Lưu cấu hình báo "Chưa nhập key!" nếu để trống key.
- Thêm mục "Hướng dẫn" trong popup: cài extension, lấy/nhập API key Gemini, bật tự trả lời, 3 chế độ, chọn bài, hai thanh năng lượng, mục Tự động, ảnh nền, xử lý lỗi.
- Hai thanh trên đầu trừ dần: Lượt = số lượt còn lại, Bài = số bài còn lại (không tăng lên nữa); thanh Lượt chuyển đỏ khi còn <= 25%.
- Sửa UI: danh sách môn/bài không còn khung cuộn lồng trong khung cuộn chính; bỏ nút "+" của thanh Lượt (trước đây mở nhầm bảng "Số bài").
- Chưa thử trong Chrome thật: model gemini-3.5-flash-lite (nếu Google báo 404 thì sửa tên model trong Cấu hình AI).
### v2.2.0
- Chọn bài: popup có mục "Bài học" liệt kê các bài của môn đang mở (đọc từ khung Course Lesson List), mỗi bài một nút Chọn, kèm Chọn hết / Bỏ hết. Lưu theo từng môn (ednxLessonLists, ednxSubject, ednxLessonPicks).
- Có tick bài: chỉ làm các bài đã tick (bỏ qua bài đã xong N/N), không bấm "Học bài tiếp theo" mà chọn thẳng bài tick kế tiếp, dừng khi hết bài tick; HUD hiện số bài = số bài tick. Không tick bài nào: chạy tuần tự như v2.1.0.
- Chưa thử trên trang thật: bấm thẳng thẻ bài khi bài cũ đã xong (chưa biết chat có chuyển bài khi không ở trạng thái trống).

### v2.1.0
- Đổi tên thành "Super Creek hỗ trợ học tập".
- Làm lại popup: ngang 720x560, phong cách menu game, HUD (lượt, bài, môn, trạng thái), 3 chế độ (Chỉ trả lời / Nhiều bài / Nhiều môn), danh sách môn dạng thẻ, các bảng con (Cấu hình AI, Nhật ký, Tự động, Số bài, Ảnh nền, Chẩn đoán).
- Logic content/background giữ nguyên v2.0.0.

### v2.0.0
- Viết lại content.js gọn hơn (~1750 → ~1050 dòng).
- Bot báo ĐÚNG rồi đứng im: tin vừa khen vừa hỏi thì vẫn trả lời; chỉ khen thì chờ 10s rồi tự gửi "tiếp tục".
- Popup/Dump DOM không còn nhận nhầm frame /home.
- Chỉ frame có ô chat mới bật chat; khung chat đóng thì dừng im lặng, mở lại tự bật.
- Môn "đang chạy" không còn kẹt khi F5 tay / đóng chat.
- Hết 30s chờ ổn định thì bỏ tin thay vì chờ lặp.
- Nộp thất bại: giữ đáp án, thử nộp lại sau 2s (không gọi lại API).
- Lỗi API: chờ 3s rồi thử lại.
- Sang bài mới khi đang chờ AI thì hủy đáp án bài cũ.
- sha256 có dự phòng khi không có crypto.subtle.

### v1.9.5
- Bật Auto Answer thì xoá ednxCurrent (sửa lỗi bật lại lần 2 thì đứng im).

### v1.9.4
- Cho bấm lại cùng nút "Bắt đầu học" sau 15s.

### v1.9.3
- Bỏ điều kiện "frame phải có ô chat" khi bấm nút bắt đầu.

### v1.9.2
- Nút bắt đầu: mỗi nút bấm 1 lần; chỉ reset lượt khi bật tự chạy khoá.

### v1.9.1
- Tự bấm "Bắt đầu học" ở khung "Em đã sẵn sàng bắt đầu học chưa?".

### v1.9.0
- Đọc danh sách môn ở My Courses, tick môn, tự chạy các môn đã tick (hàng chờ, F5 sang môn kế).
- Chat tự bật lại sau F5.

### v1.8.0
- Tự xử lý khung "Làm rõ ý định" (chọn "Tiếp tục sang phần sau" → "Xác nhận lựa chọn").
- AI trả thêm "kind" (question / wrong / correct / end), gửi kèm đáp án vừa nộp.
- Gợi ý khi sai 2 lần (mặc định tắt).
- Tự chạy nhiều bài trong một môn.

### v1.6.4
- Khoá canvas = băm nội dung thu nhỏ 128x64 (sửa lỗi hai tin canvas giống kích thước bị coi là trùng).
- Canvas chưa vẽ xong coi là hình đang tải.
- Bot hỏi lại sau khi sai: tin sau mốc nộp luôn là tin mới.

### v1.6.3
- Nhớ chữ ký tin đã xử lý, quét im lặng (sửa tràn nhật ký do quét lại cùng tin).

### v1.6.1
- Đọc và gửi hình (img, canvas, svg, background-image) cho AI; chụp tab dự phòng.
- Popup giao diện avatar + ảnh nền.

### v1.5.4
- Lỗi Gemini 400: tự hạ cấp (bỏ thinkingConfig, rồi bỏ responseMimeType); thông báo lỗi kèm tên model.

### v1.5.3
- Không loại tin bot có huy hiệu "INT: ..."; làm sạch thêm huy hiệu và giờ gửi dính chữ.

### v1.5.2
- Tìm khối tin ở mọi độ sâu; quét lại định kỳ 1.5s; tự gắn lại observer; hàng đợi ghi log; nhận diện tin "Đang xử lý".

### v1.5.0
- Máy trạng thái chat (IDLE → WAIT_STABLE → ASKING → FILLING → SUBMITTING → WAIT_NEW), chống chạy trùng, runId, lọc nội dung, chờ ổn định, giảm token, chịu reload extension.
