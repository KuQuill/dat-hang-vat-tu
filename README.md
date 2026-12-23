# Hệ thống đặt hàng vật tư (web app)

Web app chạy trên GitHub Pages, cài được lên điện thoại như ứng dụng (PWA), dữ liệu lưu trên Supabase.

```
dat-hang-vat-tu/
├── app/                               # web app (đưa lên GitHub Pages)
│   ├── index.html · styles.css · manifest.webmanifest · sw.js · icons/
│   └── js/
│       ├── config.js                  # ← cấu hình Supabase
│       ├── core.js                    # trạng thái, tiện ích, so khớp vật tư
│       ├── backend-supabase.js        # gọi Supabase
│       ├── backend-demo.js            # chế độ demo (dữ liệu mẫu trên máy)
│       ├── main.js                    # khởi động, đăng nhập, đồng bộ
│       └── views-*.js                 # các màn hình
├── supabase/migrations/001_init.sql   # bảng, phân quyền, kho ảnh, hàm
├── supabase/functions/admin-users/    # Edge Function: quản trị tạo/khoá/xoá tài khoản
└── docs/LENH_BOT.md                   # lệnh bot Telegram (giai đoạn sau)
```

## Thử ngay (chế độ demo)

Web app dùng ES module nên cần mở qua web server (không mở trực tiếp file):

```powershell
python -m http.server 8765 --directory app
```

Mở http://localhost:8765 → đăng nhập nhanh bằng 4 vai: công trường, quản lý, phòng vật tư, quản trị.

## Quy trình

```
Công trường đặt PR ──► Phòng vật tư duyệt ──► hệ thống tự lập kế hoạch giao
                                               ├─ 🏬 lấy KHO TỔNG trước (giữ hàng cho PR này)
                                               └─ 🛒 phần thiếu → "cần mua"
                                                       │
                       Phòng vật tư gom "cần mua" ──► ĐỀ XUẤT MUA ──► Thu mua
                                                       ◄── NCC / giá / ngày về / PO tự cập nhật vào PR
Phòng vật tư chuyển đợt sang "Đang giao" ──► Công trường bấm ✔ NHẬN HÀNG
      • đủ & đạt  → đã nhận, hàng/thiết bị chuyển vị trí về công trường
      • thiếu / thừa / sai chủng loại / kém chất lượng → ghi chú + ảnh → "Có vấn đề"
            └─► Phòng vật tư xử lý: Chấp nhận · Giao bù phần thiếu · Trả lại, giao lại
```

## Các màn hình

| Màn hình | Ai dùng | Nội dung |
|---|---|---|
| **Tổng quan** (tab đầu, mở ngay khi đăng nhập) | Mọi người — phòng vật tư / quản lý / quản trị xem toàn công ty, công trường xem dự án của mình | Thẻ số liệu PR theo trạng thái và trễ hạn · Việc cần chú ý hôm nay (trễ, có vấn đề, sắp đến hạn chưa giao, chờ duyệt > 2 ngày) · Bảng theo dự án / hạng mục (PR mở, dòng hàng mở, % nhận đủ, PR trễ, cần hàng sớm nhất) · Kho tổng (dưới tồn tối thiểu, hết hàng) · Thời gian xử lý trung bình · Biểu đồ 8 tuần. Kỳ: đơn đang mở + 30 ngày (đổi được). **Bấm mọi con số / dòng để đi tới danh sách và chi tiết PR** (mở ở Theo dõi, có nút ← Quay lại Tổng quan) |
| **Nhận hàng** (tab thứ 2, có số đợt đang chờ nhận) | Mọi người — công trường thấy hàng của dự án mình và PR mình đặt; phòng vật tư / quản lý lọc theo công trường | Mỗi đợt hàng đang giao tới là 1 thẻ: **✔ Nhận đủ** (1 bước xác nhận, chọn ngày, chụp ảnh tuỳ chọn) hoặc **⚠ Có vấn đề** (thiếu / thừa / sai / hỏng). **Nhận đủ cả phiếu** bằng 1 nút. Hàng chưa báo giao (tới sớm) vẫn nhận được ở mục thu gọn bên dưới. Hàng theo chiếc mua mới (xe, máy) phải ghi biển số / seri nên luôn mở hộp thoại đầy đủ |
| **1. Thông tin** | Mọi người | Công trường, ngày cần, địa điểm giao; thông tin cá nhân; đổi mật khẩu |
| **2. Đặt hàng** | Công trường · Quản lý · Quản trị | Hạng mục thi công, **ngày cần có hàng**, **nơi nhận hàng + người nhận + SĐT**, diễn giải, vật tư (vật tư mới hiện **mã tự động dự kiến**) (gợi ý từ kho + **số còn trống ở kho tổng**, báo **cần mua mới**), dán từ Excel, ảnh |
| **3. Theo dõi & nhận hàng** | Mọi người | Toàn bộ PR. **Quản lý duyệt**; phòng vật tư chia đợt, chọn nguồn kho / mua, NCC, PO, ngày về. Công trường **xác nhận nhận hàng** từng đợt |
| **4. Kho & tài sản** | Mọi người xem · phòng vật tư sửa | **Vật tư theo số lượng** (vị trí, tình trạng, ảnh, tồn tối thiểu, đang giữ cho PR) · **Tài sản từng chiếc** (mã tài sản, biển số, vị trí, tình trạng, lịch sử, **tem QR**) · **Nhóm vật tư** |
| **5. Đề xuất mua** | Phòng vật tư | Danh sách cần mua → lập đề xuất → cập nhật trạng thái, NCC, đơn giá, ngày về, PO |
| **Dự án** | Quản lý · Quản trị | Khai báo dự án, hạng mục thi công; xoá dự án / hạng mục chưa có PR |
| **6. Tài khoản** | Quản trị | Tạo tài khoản, đổi quyền, gán công trường, khoá, đặt lại mật khẩu, xoá tài khoản chưa có dữ liệu |
| **7. Nhật ký** | Quản trị | Mọi lần thêm / sửa / xoá dữ liệu, đăng nhập, thao tác tài khoản: ai, lúc nào, trường nào đổi từ gì sang gì. Lọc theo nhóm, người, ngày, mã; xuất CSV. Không ai sửa / xoá được nhật ký |

### Số PR & thu hồi / sửa PR
- Số PR tự sinh theo dự án: **`<Mã dự án>.<Hạng mục>.PR<số>.R<lần sửa>`**, vd `SSD.MEP.PR01.R1`.
  **Hạng mục thi công** chọn ở màn hình Đặt hàng (XD Kết cấu, HT Hoàn thiện, NT Nội thất, MEP, K Khác — sửa / thêm ở màn hình **Dự án**; các mục cũ CB, CS, PCCC, HTKT, CQ, TB đã ngừng dùng cho PR mới); số thứ tự đếm riêng cho từng dự án + hạng mục.
- **Đặt nhầm?** Ở màn hình Theo dõi bấm **↩ Thu hồi & sửa** → PR chuyển *Đã thu hồi – đang sửa*, kế hoạch giao và hàng đang giữ ở kho được nhả ra →
  sửa ở màn hình Đặt hàng → **Gửi lại PR đã sửa** → thành bản **R2, R3…** và chờ duyệt lại.
- **Ảnh khi sửa PR:** mở lại PR đã thu hồi thì ảnh đã gửi hiện lại trong form, đúng dòng vật tư (viền nét đứt, nhãn *đã gửi*). Bấm ✕ để gỡ, đổi dòng ở ô chọn dưới mỗi ảnh, thêm ảnh mới như bình thường. Khi **Gửi lại PR đã sửa**, ảnh giữ lại được gắn vào đúng dòng mới, ảnh đã gỡ bị xoá khỏi PR (`update_pr(..., p_keep)`; ảnh nhận hàng không bị ảnh hưởng). Xoá một dòng vật tư thì ảnh của dòng đó chuyển thành ảnh chung, không mất.
- Thu hồi được khi PR đang chờ duyệt, bị từ chối, đã duyệt hoặc đã đặt hàng — nhưng **chưa có đợt nào đang giao / đã nhận** và Thu mua **chưa đang mua** cho PR đó.
- Người đặt hoặc quản lý thu hồi / sửa được. Người đặt huỷ được PR khi chờ duyệt / đã thu hồi / bị từ chối (PR đã duyệt: thu hồi trước rồi huỷ);
  quản lý huỷ được PR chưa có hàng đi đường (đến *Đã đặt hàng*); quản trị huỷ được đến trước khi nhận đủ.

### Đặt hàng cho xưởng nội thất (1 PR cho nhiều dự án)
- Ở màn hình **Dự án**, khai báo xưởng (vd mã `XNT`) và tick **🏭 Là xưởng sản xuất**.
- Ở Sheet 1 chọn xưởng → màn hình Đặt hàng có thêm cột **Dùng cho dự án**: mỗi dòng bấm **＋ Chọn dự án** để chia số lượng cho một hoặc nhiều dự án
  (vd 100 tấm MDF = SSD 60 · TTN 30). Phần chưa chia là **dự phòng xưởng**. Dán từ Excel: cột thứ 6 ghi `SSD:60; TTN:30`.
- Hàng giao và nhập kho về xưởng như PR thường. Ở Theo dõi, PR xưởng có nhãn **🏭 Cho SSD, TTN**; lọc theo dự án SSD sẽ thấy cả PR của xưởng có phần cho SSD;
  file Excel xuất ra có cột *Dùng cho dự án*; phiếu PDF có cột chia và dòng tổng hợp các dự án.

### Bảng theo dõi PR: lọc & sắp xếp
- Lọc theo công trường, trạng thái, ngày tạo, **hạng mục thi công**, **người đặt**, đơn của tôi, trễ hạn, **có dòng cần mua** (phòng vật tư), **bot Meko AI duyệt thay**.
- **Xếp theo** ngày tạo / ngày cần / ngày về dự kiến / cập nhật gần nhất / số PR / công trường / người đặt / trạng thái / tiến độ nhận hàng — chọn ở ô *Xếp theo* hoặc bấm tiêu đề cột; nút ▼/▲ đổi chiều. File Excel xuất theo đúng thứ tự đang xem.

### Duyệt qua bot Meko AI
- Người duyệt gõ **Approve** trong nhóm nội bộ → bot gọi `app.approve_pr(<id người duyệt>, <số PR>, true, null, 'bot')` từ phía máy chủ.
- Cột `purchase_requests.approved_via` = `web` | `bot`. PR do bot duyệt hiện nhãn **🤖 Bot Meko AI duyệt thay <tên>** ở chi tiết PR; nhật ký ghi thêm dòng *Kênh duyệt*. Duyệt trên web luôn ghi `web`.

### Ngày về / NCC / PO: nhập một lần (phòng vật tư)
- **Hàng mua mới không cần nhập ngày về ở PR.** Ở *Đề xuất mua* tích các đợt cần mua → **Lập đề xuất mua**: hộp lập có thêm ô *Nhà cung cấp · Ngày về dự kiến · Số PO · Trạng thái* nhập **một lần** cho mọi dòng; hệ thống ghi vào đề xuất và tự cập nhật xuống mọi đợt của các PR liên quan (`create_proposal(..., p_defaults)`).
- Ô để trống: dòng đề xuất lấy sẵn ngày về sớm nhất / NCC / PO đã nhập ở các đợt PR (không phải gõ lại).
- Trong đề xuất: thanh **Áp dụng cho tất cả dòng** (NCC / ngày về / PO → `update_proposal_all`) và nút **💾 Lưu tất cả dòng** (lưu mọi dòng đã sửa trong 1 lần bấm).
- Ở chi tiết PR, đợt mua đã nằm trong đề xuất chỉ hiện NCC / PO / ngày về kèm link **✏ sửa ở DX-…** — mỗi thông tin chỉ nhập ở một chỗ. Đợt lấy từ kho tổng không còn ô NCC / PO.

### Tích chọn nhiều vật tư, nhập ngày về 1 lượt (phòng vật tư)
- Màn hình **Theo dõi**: mỗi dòng vật tư còn mở trong chi tiết PR có ô tích (ô ở tiêu đề = chọn cả phiếu). Chọn được ở nhiều PR cùng lúc; PR có dòng đã chọn hiện nhãn *☑ n dòng đã chọn*.
- Nút **☑ Chọn vật tư chưa có ngày về**: tích sẵn mọi vật tư còn mở chưa có ngày về trong danh sách đang lọc (không cần mở từng PR).
- Khi có dòng được chọn, thanh ở cuối màn hình cho nhập **Ngày về · NCC · Số PO · Trạng thái** rồi **Áp dụng** — cập nhật mọi đợt còn mở của các dòng đã chọn (`update_items` theo từng dòng).
- **Đề xuất mua**: ô tích ở đầu mỗi dòng; thanh *Áp dụng* chỉ áp cho các dòng đã tích, không tích thì áp cho cả đề xuất.

### Đề xuất mua: gom theo dự án
Danh sách *Vật tư cần mua mới* gom theo **dự án** → trong mỗi dự án gom theo vật tư → từng đợt. Tích cả dự án, một vật tư hoặc từng đợt rồi bấm *Lập đề xuất mua*; khi lập đề xuất, các đợt cùng vật tư vẫn gộp thành 1 dòng.

### Excel dễ đọc (như phiếu PDF)
- **⬇ Xuất Excel** ở màn hình Theo dõi: mỗi PR một dải tiêu đề (số PR, dự án, người đặt, ngày cần, nơi nhận, trạng thái), bên dưới là các dòng vật tư / đợt giao; **ảnh của dòng vật tư nhúng ngay trong ô**, **link sản phẩm bấm được**, cột rộng sẵn, dòng tiêu đề cố định, có nút lọc. Sheet **Hinh anh** in mọi ảnh cỡ lớn (3 ảnh mỗi hàng, ghi rõ PR / dòng). Dùng ExcelJS (tải khi bấm xuất); lỗi thì tự xuất bản dữ liệu thường như trước.
- **⬇ Excel phân việc** cũng có ảnh vật tư, link bấm được, tô màu ưu tiên và ô cần điền.

### Excel phân việc (phòng vật tư)
Màn hình Theo dõi → **⬇ Excel phân việc** (chỉ phòng vật tư / quản trị): mọi việc còn mở của các PR đã duyệt theo bộ lọc đang xem — mỗi đợt giao (hoặc dòng chưa chia đợt) một dòng, kèm **Việc cần làm** (xử lý vấn đề nhận hàng · chia đợt / chọn nguồn · xuất kho · lập đề xuất mua · theo dõi thu mua · giao hàng · nhắc nhận hàng), **Ưu tiên** (Cao: có vấn đề / trễ / cần trong 3 ngày; Trung bình: trong 7 ngày) và cột trống **Người phụ trách / Hạn xử lý / Ghi chú phân công** để chia việc. Kèm sheet tổng hợp theo dự án, theo loại việc và hướng dẫn.

### Link sản phẩm trong ghi chú
Dán link (`https://…` hoặc `www.…`) vào ghi chú dòng vật tư hoặc ghi chú PR → bấm được ở màn hình Theo dõi và trong file PDF.

### Xuất PDF để ký
Ở màn hình Theo dõi (hoặc ngay sau khi gửi PR) bấm **⬇ Xuất PDF** → tải file `SỐ-PR.pdf`: phiếu đề nghị cấp vật tư A4 gồm thông tin PR, bảng vật tư và 2 ô ký (Người đặt hàng · Chỉ huy trưởng) để ký và gửi lên nhóm. Ảnh người đặt gửi kèm PR được in ở trang sau (3 ảnh mỗi hàng, ghi rõ dòng vật tư); link trong ghi chú bấm được trong PDF.

### Dự án / công trường
Màn hình **Dự án** (quản lý, quản trị): thêm / sửa **mã dự án**, tên dự án, địa chỉ, chỉ huy trưởng, ngừng dự án. Dự án / hạng mục chưa có PR (và không còn tồn kho, tài sản) thì xoá được bằng nút 🗑; đã có PR thì chỉ chuyển "Ngừng" / "Ẩn".
Mã dự án đã có PR thì không đổi được (vì nằm trong số PR).

### Nhập tài khoản hàng loạt (CSV)
Màn hình **Tài khoản → 📋 Nhập CSV hàng loạt** (quản trị). Cột: `Họ tên, Email, Mật khẩu, Quyền, Mã dự án`.
Mật khẩu để trống → tự tạo. Quyền: Công trường / Quản lý / Phòng vật tư / Quản trị (hoặc site / manager / procurement / admin). Ghi "Thu mua" sẽ được tính là Phòng vật tư.
Xem trước từng dòng (dòng lỗi bị bỏ qua), tạo xong tải được file danh sách email + mật khẩu để gửi nội bộ.

### Mã vật tư & nhóm
Mã dạng `NHÓM-0001`: **CG** Cơ giới · **MM** Máy móc · **DC** Công cụ dụng cụ · **KC** Kết cấu · **HT** Hoàn thiện · **NT** Nội thất · **MEP** · **K** Khác.
Phòng vật tư thêm nhóm / nhóm con trong *Kho & tài sản → 🗂 Nhóm vật tư*. Mỗi nhóm có:
- **Cách quản lý**: *Theo số lượng* hoặc *Từng chiếc* (CG, MM mặc định từng chiếc).
- **Theo dõi tại công trường**: bật cho đồ luân chuyển (DC – giàn giáo, cây chống…) để sau khi nhận, số lượng được ghi vào tồn của công trường và có thể **điều chuyển trả về kho**. Vật tư tiêu hao (KC, HT…) chỉ trừ kho tổng.

### Tồn kho & vị trí
- Mỗi dòng tồn = vật tư + **vị trí** (Kho tổng hoặc công trường) + **tình trạng** (Mới / Đã qua sử dụng / Hỏng / Đang sửa) + ảnh.
- Khi công trường **xác nhận nhận hàng** xuất từ kho tổng: kho tổng tự trừ; thiết bị / đồ luân chuyển tự chuyển vị trí sang công trường đó.
- **⇄ Điều chuyển**: chuyển giữa kho ↔ công trường, đổi tình trạng (vd hỏng → đang sửa). Mọi thay đổi lưu lịch sử.
- **Tem QR**: *Tài sản → 🏷 In tem QR* (khổ A4, 3 cột). Quét bằng camera điện thoại sẽ mở thẳng trang thông tin tài sản.

---

### Lọc & báo cáo tồn kho
- **Kho & tài sản → Vật tư**: chip lọc theo **nhóm**, chip **màu theo loại** (Melamine, Laminate, Veneer, Phủ men, Phủ film PVC, Ván thô, Gỗ tự nhiên), lọc **nhóm con, độ dày, phân loại, vị trí, tình trạng**, **chỉ hết hàng**, **dưới tồn tối thiểu**; sắp xếp theo mã / tên / nhóm / độ dày / phân loại / mã phủ / tồn / vị trí / ngày cập nhật (bấm tiêu đề cột hoặc chọn "Xếp theo").
- Độ dày, phân loại, mã phủ: khai báo ở nút ✏ của dòng tồn; để trống thì tự nhận từ tên (vd "MDF 17MM PHỦ MELAMINE 2 MẶT", "PLYWOOD 12M", "LK705D") — chữ nghiêng = tự nhận.
- **⬇ Xuất báo cáo kho**: file Excel theo đúng bộ lọc và thứ tự đang xem — sheet *Ton kho* (chi tiết, có tiêu đề, ngày, người xuất, bộ lọc) và sheet *Tong hop* (theo nhóm · phân loại · độ dày · ĐVT).

### Tiếng Việt / English
- Nút **🌐 EN / 🌐 VI** ở góc trên (và ở trang đăng nhập) chuyển giao diện; lựa chọn lưu trên từng máy.
- Chữ giao diện dịch theo từ điển `app/js/i18n-en.js` (thêm câu mới vào đây khi sửa giao diện). Phiếu PDF và file xuất Excel/CSV giữ tiếng Việt.
- Tên vật tư, quy cách, nhóm, nhóm con, hạng mục: lưu ở cột `name_en` / `spec_en`. Tên mới khai báo tiếng Việt được trình duyệt **tự dịch** bằng dịch vụ miễn phí MyMemory (tối đa 25 tên mỗi lần cập nhật, hạn mức ~5.000 ký tự/ngày cho mỗi máy) rồi lưu chung cho mọi người. Đổi tên tiếng Việt → bản dịch tự xoá để dịch lại.
- Phòng vật tư / Quản trị sửa bản dịch chưa chuẩn ở **Kho & tài sản → 🌐 Tên tiếng Anh**. Ô tìm vật tư nhận cả tên tiếng Anh.
- Tên dự án, tên người, tiêu đề PR, ghi chú… là dữ liệu tự do, giữ nguyên như người dùng nhập.

## Trạng thái hiện tại

- 🌐 **Web app**: https://vattu.mekongdecor.com/ (GitHub Pages, tên miền riêng; link cũ kuquill.github.io/dat-hang-vat-tu tự chuyển sang) — tự cập nhật mỗi khi push thay đổi trong `app/` lên nhánh `main`.
- DNS: bản ghi `CNAME vattu → kuquill.github.io` đặt tại **dns.cloud360.vn** (DNS thật của mekongdecor.com, không phải cPanel).

- Đã tạo project Supabase **dat-hang-vat-tu** (Singapore, gói miễn phí), đã chạy toàn bộ SQL, đã triển khai Edge Function `admin-users`.
- `app/js/config.js` đã trỏ tới project này.
- Có 2 công trường thử nghiệm (TEST01, TEST02), 4 tài khoản thử nghiệm và 1 PR mẫu (PR-2026-0001).
  Mật khẩu nằm trong `TAI_KHOAN_THU_NGHIEM.md` (đã đưa vào `.gitignore`, không đẩy lên GitHub).
- **Việc còn lại trong Dashboard** (Authentication): tắt *Allow new users to sign up*; đặt *Site URL* = link GitHub Pages; bật *Leaked password protection* nếu gói cho phép.
- Khi dùng thật: tạo tài khoản quản trị thật → khoá các tài khoản `@vattu.test` → xoá dữ liệu thử (xem cuối file).

## Bước 1 — Tạo Supabase

1. https://supabase.com → **New project** → Region **Southeast Asia (Singapore)**.
2. **SQL Editor** → chạy lần lượt `001_init.sql`, `002_pr_code_recall_sites.sql`, `003_work_categories_receiver.sql`, `004_roles_manager.sql`, `005_workshop_alloc.sql`, `006_audit_log.sql`, `007_delete_site_category.sql`, `008_english_names.sql`, `009_material_attrs.sql`, `010_import_new_codes.sql`, `011_approved_via.sql`, …, `018_proposal_defaults.sql`, `019_edit_pr_images.sql`, `020_rls_initplan.sql` (tăng tốc đọc dữ liệu: RLS gọi hàm kiểm tra quyền 1 lần mỗi truy vấn), `021_seq_3_digits.sql` (số PR từ 100 trở lên giữ đủ 3 chữ số) (thư mục `supabase/migrations/`).
3. Thêm công trường:
   ```sql
   insert into public.sites (code, name, address, manager) values
     ('LA01', 'Nhà xưởng Long An', 'KCN Tân Đức, Long An', 'Phạm Văn Hùng');
   ```
4. **Authentication → Sign In / Providers → Email**: tắt *Allow new users to sign up*.
5. **Authentication → URL Configuration → Site URL**: điền link GitHub Pages (Bước 4).

## Bước 2 — Tài khoản

Quản trị đầu tiên (1 lần): *Authentication → Users → Add user* (tick Auto Confirm), rồi:
```sql
update public.profiles set role = 'admin' where email = 'admin@congty.vn';
```
Các tài khoản khác tạo trong web app (màn hình **Tài khoản**) sau khi triển khai Edge Function:
```powershell
npx supabase login
```
```powershell
npx supabase link --project-ref <mã-project>
```
```powershell
npx supabase functions deploy admin-users
```

| Quyền | Được làm |
|---|---|
| `site` Công trường | Đặt PR; theo dõi; **xác nhận nhận hàng** PR của mình / công trường mình; thu hồi, sửa, huỷ PR của mình; xuất PDF; thêm ảnh |
| `manager` Quản lý | Như công trường cho **mọi dự án** + **duyệt / từ chối PR** + khai báo dự án, hạng mục thi công |
| `procurement` Phòng vật tư | (gộp cả Thu mua) Kế hoạch giao, chọn nguồn kho / mua, NCC, PO, ngày về, xử lý vấn đề nhận hàng, **cập nhật kho & tài sản**, đề xuất mua. Không lập / duyệt PR |
| `admin` Quản trị | Tất cả + quản lý tài khoản |

## Bước 3 — Nhập dữ liệu ban đầu

Đăng nhập phòng vật tư → **Kho & tài sản**:
- **Vật tư**: *📋 Nhập từ Excel* → chọn thẳng file Excel kho đang có (.xlsx). Hệ thống tự nhận cột (Mã, Tên, Quy cách, ĐVT, Số lượng, Vị trí…) theo dòng tiêu đề, cho chỉnh lại và xem trước; **ảnh vật tư chèn trong file** (ảnh đặt trong ô hoặc Insert → Picture → Place in Cell) được gắn theo dòng. Dòng không có số lượng (tiêu đề nhóm, tổng cộng) tự bỏ qua. *⬇ File mẫu* tải mẫu .xlsx có hướng dẫn. Chọn *Kiểm kê*.
- **Tài sản**: *📋 Nhập từ Excel*, mỗi dòng một chiếc (mã loại, tên, biển số, vị trí, tình trạng).

Nếu muốn giữ **mã cũ**: nhập danh mục vào bảng `materials` trước (Table Editor → Import CSV), rồi đồng bộ bộ đếm:
```sql
update public.material_groups g set seq = greatest(seq, coalesce((select max(substring(m.code from '[0-9]+$')::int)
  from public.materials m where m.group_code = g.code), 0));
```

## Bước 4 — Đưa web app lên GitHub Pages

1. Sửa `app/js/config.js`: `SUPABASE_URL`, `SUPABASE_ANON_KEY` (anon / publishable key — **không** dùng service_role).
2. Tạo repo GitHub, đưa thư mục lên.
3. **Settings → Pages → Build and deployment**: chọn *GitHub Actions* và thêm workflow đưa thư mục `app/` lên Pages,
   hoặc đơn giản: đặt nội dung `app/` vào thư mục `docs/` của nhánh `main` và chọn *Deploy from a branch → main /docs*.
4. Mọi người mở link `https://<to-chuc>.github.io/<repo>/` → đăng nhập. Trên điện thoại: menu trình duyệt → **Thêm vào màn hình chính**.

**Phát hành bản mới**: sửa code → tăng `APP_VERSION` trong `config.js` **và** `CACHE` trong `sw.js` → push. Người dùng mở lại app là có bản mới.

## Lưu ý

- Mất mạng: vẫn xem dữ liệu đã lưu, đặt đơn (kể cả ảnh) → tự gửi khi có mạng.
- Ảnh tự nén ≤1600px, lưu trong kho ảnh riêng tư; link xem ảnh có hạn 1 giờ.
- Chưa có: phiếu xuất kho / biên bản giao nhận PDF có QR (giai đoạn sau), bot Telegram (`docs/LENH_BOT.md`).

## Xoá dữ liệu thử nghiệm (trước khi dùng thật)

Chạy trong SQL Editor (giữ nguyên nhóm vật tư; xoá PR, kho, tài sản, vật tư, công trường TEST):
```sql
truncate public.proposal_line_batches, public.proposal_lines, public.purchase_proposals,
         public.pr_attachments, public.pr_history, public.pr_deliveries, public.pr_items, public.purchase_requests,
         public.asset_history, public.assets, public.stock_log, public.stock, public.doc_counters cascade;
delete from public.materials;
update public.material_groups set seq = 0;
update public.profiles set site_id = null where site_id in (select id from public.sites where code like 'TEST%');
delete from public.sites where code like 'TEST%';
```
Ảnh thử trong Storage → bucket `pr-images` xoá thủ công nếu cần.


### Giao diện điện thoại (v3.14)
- Đầu trang gọn: khi cuộn chỉ thanh tab dính trên cùng; tab đang mở tự cuộn vào giữa.
- Đặt hàng: mỗi dòng vật tư là 1 thẻ (tên, quy cách, số lượng + ĐVT, ghi chú), không phải kéo ngang.
- Theo dõi: bộ lọc thu gọn sau nút **⚙ Bộ lọc & sắp xếp**; bảng PR ẩn cột Ngày tạo, Người đặt, Ngày về dự kiến.
- Hộp thoại trượt từ dưới lên, nút to; ô nhập cỡ chữ 16px để iPhone không tự phóng to.
- Tổng quan có dải nhắc "📦 Có n đợt hàng đang giao tới" bấm sang Nhận hàng.

### Cấp duyệt, xử lý trước duyệt, xoá PR, lưu tạm, danh mục mã (v3.15)
- **Cấp duyệt PR** (Tài khoản → cột *Cấp duyệt PR*): *Không duyệt* · *Trưởng phòng* (duyệt PR có tick “Giá trị dưới 500 USD”) · *PM dự án* và *Ban giám đốc* (duyệt mọi PR). Quản trị vẫn duyệt tay được mọi PR.
- Khi lập PR có ô tick **Giá trị dưới 500 USD (tạm tính)**. Người lập có quyền duyệt PR đó (trưởng phòng + có tick, PM, ban giám đốc) → PR **tự duyệt** khi gửi.
- **🛒 Xử lý trước khi duyệt** (phòng vật tư): mở chia đợt, xuất kho, đề xuất mua, đặt hàng cho PR đang chờ duyệt. PR vẫn *Chờ duyệt*; duyệt xong lên thẳng trạng thái theo tiến độ; bị từ chối → các đợt chưa nhận chuyển Huỷ.
- **🗑 Xoá PR**: người lập, phòng vật tư, quản lý xoá hẳn PR chưa đặt mua / chưa giao và không nằm trong đề xuất mua (gõ XOA để xác nhận). PR đã đặt hàng dùng *Huỷ phiếu*.
- **💾 Lưu tạm**: lưu nháp PR (kể cả ảnh) lên hệ thống, mở lại ở mục *PR lưu tạm* trên mọi máy; gửi PR xong bản lưu tạm tự xoá.
- **Kho → 🏷 Danh mục mã vật tư** (phòng vật tư): ✏ sửa tên (cảnh báo nếu tên mới khác hẳn tên cũ), 🔀 gộp mã trùng (chuyển dòng PR, đề xuất mua, tồn kho, tài sản sang mã giữ lại). Tên / mã cũ luôn được giữ, gõ tên cũ khi đặt hàng vẫn ra mã đang dùng. Migration `022_approval_levels_drafts_merge.sql`.


## Kiểm tra PR trước khi gửi, chèn dòng, không tự đổi mã vật tư (v3.16)

- Bấm **Gửi đơn hàng** → màn hình **Kiểm tra PR trước khi gửi** liệt kê mọi dòng. Dòng giống vật tư đã có trong kho phải tự chọn mã đúng hoặc **Giữ đúng tên tôi gõ** (chỉ chọn sẵn khi tên + quy cách trùng hoàn toàn). **← Quay lại sửa** giữ nguyên nội dung đang nhập.
- Sau khi gửi có nút **✏ Sửa lại PR này** (thu hồi rồi mở lại để sửa, gửi lại thành bản R tiếp theo).
- Nút **＋** ở mỗi dòng chèn một dòng mới vào phía trên dòng đó.
- Web luôn gửi `force_new: true` cho dòng chưa có mã: máy chủ không còn tự gán dòng mới sang mã gần giống (trước đây `find_or_create_material` gán khi điểm giống ≥ 0,6, ví dụ "Đá mài" → "Máy mài đá 2 đầu"). Từ v3.16.1 (migration 023) máy chủ cũng không gán gần giống cho bot, nhập tồn từ file / dán Excel, nhập tài sản hàng loạt: chỉ dùng mã có sẵn khi tên + quy cách trùng hẳn (không phân biệt dấu, hoa/thường), trùng tên cũ của mã đã đổi tên / gộp, hoặc không ghi quy cách và đúng một mã cùng tên. Còn lại tạo mã mới — mã trùng gộp ở Danh mục mã vật tư.


## PR lập hộ — người đặt hàng khác người nhập liệu (v3.17)

- Form lập PR có ô **Người đặt hàng (người yêu cầu)**: chọn tài khoản trong gợi ý, hoặc gõ họ tên nếu người yêu cầu chưa có tài khoản. Để trống = chính người đang đăng nhập.
- `purchase_requests.requested_by` là tài khoản nhập liệu; `requested_for` (tài khoản) / `requested_for_name` (họ tên) là người yêu cầu. Mục "Người đề nghị" và ô ký "Người đặt hàng" trên phiếu PDF, cột Người đặt ở Theo dõi, `track_pr` và thông báo duyệt dùng người yêu cầu; phiếu có thêm dòng "Người nhập liệu".
- PR lập hộ (người gửi không phải người yêu cầu) **không tự duyệt**, luôn ở Chờ duyệt. Tài khoản đánh dấu `profiles.is_bot` không bao giờ tự duyệt PR nó gửi và bắt buộc ghi người đặt hàng. Đánh dấu bot bằng SQL: `update profiles set is_bot = true where email = '…'`.
- Người yêu cầu có tài khoản được thu hồi / sửa / huỷ / xoá / thêm ảnh / xác nhận nhận hàng như người tạo PR. Migration 024.
