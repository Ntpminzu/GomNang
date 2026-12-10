# Kế hoạch triển khai chuẩn hóa địa điểm dự án GomNang

> **Thực hiện:** Sau khi An duyệt kế hoạch, dùng `superpowers:executing-plans`. Đánh dấu từng ô ngay sau khi kiểm chứng và ghi kết quả thực tế dưới bước tương ứng.

**Mục tiêu** · Chủ dự án lưu địa chỉ theo tỉnh/thành, phường/xã và địa chỉ chi tiết. Người xác minh duyệt được thay đổi địa điểm. Agent tìm đúng phạm vi địa bàn trên cả dữ liệu mới và cũ.

**Kiến trúc** · Một danh mục hành chính có phiên bản cấp mã cho form, validation backend và bộ lọc Agent. Dự án lưu mã phường/xã và địa chỉ chi tiết, suy ra tỉnh/thành từ danh mục. Trường `location` tiếp tục cung cấp chuỗi hiển thị cho các caller hiện có. Luồng xác minh và đề nghị sửa giữ bản chụp địa chỉ tại thời điểm gửi.

**Nền tảng** · Tái sử dụng TypeScript workspace `@gomnang/domain`, Express, Zod, Drizzle/PostgreSQL, PGlite, React, bộ form của GomNang, Node test runner và Playwright.

**Spec** · Thiết kế đã được An chốt trong trao đổi. An đã duyệt kế hoạch chi tiết trước khi sửa logic. Điểm xuất phát quan sát được là nhánh `AN_thaydoidiadiem`, journal tới `0040`. [Contract hiện hành](../../api-contract.md)

## 1. Quyết định nghiệp vụ đã chốt

| Quyết định | Kết quả người dùng quan sát được |
|---|---|
| 1A, 2B | Bộ chọn tỉnh/thành → phường/xã áp dụng khi tạo, sửa và đề nghị sửa địa điểm dự án đã công khai. Cả hai lựa chọn và địa chỉ chi tiết đều bắt buộc khi ghi một địa chỉ. Địa chỉ chi tiết có thể là số nhà/tên đường, thôn/ấp, tên trường hoặc điểm tập kết. |
| 3B, 8A | Dự án cũ còn thiếu địa chỉ chuẩn phải bổ sung khi thực hiện lần chỉnh sửa tiếp theo. Nháp cũ chưa hợp lệ cũng phải bổ sung trước khi gửi xác minh, kể cả khi bấm gửi trực tiếp. |
| 4A, 5A | Agent hỗ trợ tên hành chính hiện hành và tên viết tắt. Tên trùng hoặc tên khu vực cũ mơ hồ thì hỏi rõ. Tìm theo tỉnh/thành có thể lấy dự án cũ suy ra chắc chắn cấp tỉnh. Tìm theo phường/xã cần có mã phường/xã đã xác định. |
| 6A | Dùng bộ lọc địa bàn mới cho Agent. Trang danh sách web giữ logic lọc hiện hành. Phạm vi đợt này là địa điểm. |
| 7A, 9A | Các đề nghị sửa và hồ sơ xác minh đã gửi trước cập nhật được xử lý theo nội dung đã nộp. Lần gửi mới hoặc gửi lại phải dùng địa chỉ chuẩn. |
| 10A | Đổi địa chỉ chính giữ nguyên điểm tập kết đã lưu của từng ca. |

## 2. Thiết kế kỹ thuật đề xuất

### Danh mục, schema và luồng lưu

- **Danh mục.** Dùng mã chính thức dạng chuỗi để giữ số 0 ở đầu. Đối chiếu Phụ lục I/II của Quyết định 19/2025/QĐ-TTg và thay đổi chính thức còn hiệu lực trước khi đóng gói. Ghi nguồn, ngày đối chiếu, phiên bản, số lượng và checksum của dữ liệu nhập. Mỗi phường/xã/đặc khu có đúng một mã tỉnh/thành cha. Gói dữ liệu đi cùng ứng dụng. BE và các fixture dùng cùng bản. FE HTTP lấy danh sách qua API nội bộ; mock dùng cùng catalog. [Quyết định và phụ lục](https://vanban.chinhphu.vn/?docid=214409&pageid=27160)
- **DB.** Migration cộng thêm `projects.ward_code text NULL` và `projects.address_detail text NULL`. CHECK mã phường gồm 5 chữ số khi có giá trị, chi tiết 1–200 ký tự sau trim khi có giá trị, chi tiết chỉ tồn tại cùng mã phường. Kiểm mã tồn tại và quan hệ tỉnh–phường bằng danh mục ở BE. Giữ `location text NOT NULL` làm địa chỉ hiển thị cho caller hiện có. Với lần ghi địa chỉ mới, BE ghép `detail, wardName, provinceName`, kiểm tổng tối đa 300 ký tự và lưu cả ba cột trong cùng giao dịch.
- **DTO ghi.** FE gửi `address: {provinceCode, wardCode, detail}`. Mã tỉnh chỉ dùng để kiểm cặp lựa chọn, tỉnh được suy ra khi đọc. Server lấy tên từ danh mục. Dùng chung validation địa chỉ cho tạo, sửa và đề nghị sửa; giữ kiểu đầu vào nội bộ cho đánh giá hồ sơ, chuỗi địa chỉ tương thích và fixture cũ.
- **DTO đọc.** Các projection dự án giữ `location` và trả thêm `address`. Khi biết mã phường, trả mã cùng tên phường/tỉnh và `detail` có thể là `null` cho dữ liệu cũ. Khi chưa biết mã phường, trả `address: null`. Các revision FE cần đọc được response từ BE trước cập nhật, trong đó field mới có thể vắng mặt.

| Giá trị | Nguồn và trách nhiệm |
|---|---|
| `provinceCode` | Chuỗi 2 chữ số từ danh mục. Chọn tỉnh để tải phường/xã. Kiểm đúng tỉnh cha khi ghi hoặc chuẩn hóa phạm vi tìm Agent. |
| `wardCode` | Chuỗi 5 chữ số. Dùng để định danh phường/xã, lọc chính xác và suy ra tỉnh. `NULL` trong DB khi dữ liệu cũ chưa đủ chứng cứ. |
| `detail` / `address_detail` | Chuỗi 1–200 ký tự sau trim đối với lần ghi mới. Dữ liệu cũ có thể còn `NULL` kể cả khi đã xác định mã phường. Form cần User bổ sung trước khi gửi. |
| `location` | Chuỗi hiển thị hiện có, tối đa 300 ký tự ở lần ghi mới. Chuỗi cũ được giữ qua backfill; chuỗi mới do server ghép. |
| `catalogVersion` | Mã phiên bản dữ liệu trong app và response danh mục. Dùng để đối chiếu release. Bản chụp giữ mã/tên đã trình cho người duyệt. |
| `before.address` / `proposed.address` | Bản chụp nhóm địa chỉ trong đề nghị sửa. Dùng để so sánh và kiểm xung đột. Chỉ có nhóm này nếu đang đề nghị ghi địa chỉ. |

### Dữ liệu cũ, gửi duyệt và phê duyệt

1. **Backfill có báo cáo.** Sau migration schema, runner đọc dữ liệu cũ, phân loại `ward_known`, `province_only`, `unknown`. Tự gán mã phường duy nhất nếu phần địa danh khớp chắc chắn với danh mục hoặc ánh xạ cũ → mới một–một đã kiểm. Chỉ điền chi tiết khi tách được phần điểm đến một cách chắc chắn. `TP. Thủ Đức` hoặc `Quận Gò Vấp` trong địa chỉ cũ có thể xác định cấp tỉnh nếu bằng chứng nhất quán. Riêng tên khu vực cũ chưa đủ để xác định phường mới. Chạy preview theo mặc định và chỉ ghi khi có `--apply`. Cập nhật theo từng lô, dùng điều kiện `ward_code IS NULL AND location = expectedLocation`, chạy lại an toàn và tránh ghi đè dự án vừa sửa. Giữ nguyên chuỗi `location`, hồ sơ xác minh, đề nghị sửa và điểm tập kết. Log tổng hợp số bản ghi từng nhóm và lý do chưa xác định.
2. **Tạo, sửa, gửi hồ sơ.** Chuẩn hóa và kiểm địa chỉ sau xác thực/phân quyền. Mọi lượt tạo/sửa mới cần đủ ba input. `submitProject` kiểm dữ liệu đã lưu dưới khóa dự án, trước khi ghi snapshot, assessment hoặc đổi trạng thái. Snapshot mới lưu dữ liệu địa chỉ cùng chuỗi hiển thị bằng phiên bản schema kế tiếp. Snapshot cũ vẫn đọc được. `reviewProjectInTransaction` tiếp tục kiểm quyền và số lượt nộp theo luồng hiện tại; yêu cầu địa chỉ chuẩn đặt ở lúc nộp.
3. **Đề nghị sửa.** Chủ dự án có thể gửi riêng nhóm `address` hoặc cùng các nhóm đã hỗ trợ. Với dự án cũ còn thiếu mã/chi tiết, đề nghị mới sửa bất kỳ nhóm nào cũng phải kèm địa chỉ hoàn chỉnh. Khi gửi, lưu bản chụp trước/sau, kể cả khi thay đổi duy nhất là bổ sung mã cho địa chỉ cũ. Khi duyệt, tái kiểm mã và so bộ `location/wardCode/detail` hiện tại với snapshot trước. Nếu địa chỉ đã đổi, trả xung đột và yêu cầu gửi lại. So sánh theo dữ liệu lưu, tránh coi thay đổi nhãn trong danh mục là sửa dự án. Áp địa chỉ, trạng thái đề nghị và audit trong cùng giao dịch rồi phát sự kiện theo cơ chế hiện hành. Đề nghị legacy không có trường địa chỉ tiếp tục được duyệt, trả hoặc rút theo dữ liệu cũ.

### Luồng tìm bằng Agent

1. Giữ đối số tool `findProjects({location?, keyword?, needKind?})`. Mô tả tool hướng model tách địa danh vào `location`. Ví dụ “Tìm dự án ở Hồ Chí Minh” gửi `location: "Hồ Chí Minh"`, để trống `keyword` khi chưa có từ khóa nội dung.
2. Hàm `resolveSearchLocation(text)` trả bộ lọc tỉnh, phường hoặc lý do cần làm rõ. Dùng `fold` và so theo thành phần địa danh đã chuẩn hóa, nhận tên viết tắt theo bảng alias. `HCM`, `TP.HCM` và `Hồ Chí Minh` quy về cùng mã. Nếu một tên có cả nghĩa phường hiện hành và khu vực cũ, hỏi rõ cấp địa bàn. Người dùng nói rõ “phường Gò Vấp” thì lọc phường hiện hành. Người dùng nói “quận Gò Vấp cũ” thì đề nghị chọn phường hoặc xác nhận muốn tìm toàn TP.HCM.
3. So mã trước khi lấy tối đa 5 kết quả từ catalog dự án công khai đã kiểm quyền. Với dự án chưa có mã phường, chỉ áp suy luận địa chỉ cũ cho truy vấn cấp tỉnh khi kết quả duy nhất và nhất quán. Truy vấn phường lọc theo mã. Giữ điều kiện công khai, không ẩn/xóa, `keyword`, `needKind` và bước revalidate hiện có.
4. Với địa điểm mơ hồ, tool báo yêu cầu làm rõ nội bộ. `runAgent` trả `kind:"clarification"` bằng câu hỏi về địa điểm. Giữ `choices` hiện có cho lựa chọn dự án. Kiểm riêng trường hợp Judge hỏi lại trước khi gọi tool để phân biệt lỗi Guard với lỗi lọc. Đợt này dùng chính sách Guard hiện hành.

## 3. API contract dự kiến

| Endpoint | Request, quyền và kết quả |
|---|---|
| `GET /api/locations/provinces` | Công khai. `200 {catalogVersion:string,items:{code:string,name:string}[]}`. |
| `GET /api/locations/provinces/:provinceCode/wards` | Công khai. `provinceCode` hai chữ số. `200 {catalogVersion:string,items:{code:string,name:string,provinceCode:string,kind:"ward"\|"commune"\|"special_zone"}[]}`. `400 BAD_REQUEST` nếu sai định dạng, `404 PROVINCE_NOT_FOUND` nếu mã hợp lệ về dạng nhưng không có trong danh mục. |
| `POST /api/projects`, `PUT /api/projects/:id` | Cùng dữ liệu nghiệp vụ hiện có. Body mới dùng `address: ProjectAddressInput` bắt buộc ở lần ghi. Chủ User sửa theo quyền và trạng thái hiện hành. `201/200 ProjectDetail` gồm `location` và `address`. |
| `GET /api/projects`, `GET /api/projects/:id` | Bộ lọc và quyền đọc hiện hành. `ProjectSummary/ProjectDetail` thêm trường địa chỉ. Mới có mã phường chưa đủ chi tiết thì `address.detail:null`; chưa có mã thì `address:null`. |
| `POST /api/projects/:id/submit` | User chủ dự án theo quyền hiện hành. Request và status giữ contract cũ. `422 VALIDATION_FAILED` kèm `details.address` khi nháp đã lưu thiếu địa chỉ chuẩn. Sau khi lưu hợp lệ, gửi lại theo API hiện hành. |
| `POST /api/projects/:id/review`, `GET /api/projects/:id/submissions` | Giữ quyền và request hiện hành. Response lịch sử cho đọc cả snapshot cũ và snapshot mới có địa chỉ. |
| `POST /api/projects/:id/change-requests` | Chủ User gửi patch gồm `goal?`, `needItems?`, `payout?`, thêm `address?:ProjectAddressInput`. Bắt buộc có `address` nếu dự án cũ thiếu địa chỉ chuẩn. `201 ChangeRequestDetail`. (before/proposed) thêm `address?: {location:string,address:ProjectAddressView\|null}`. Với patch địa chỉ mới, `proposed.address.address` luôn đầy đủ. |
| `GET /api/projects/:id/change-requests/:requestId`, `POST …/:requestId/review`, `POST …/:requestId/withdraw` | Giữ các quyền và status theo contract hiện hành. Review `200 ChangeRequestDetail`; khi duyệt, dự án mới phản ánh địa chỉ đề nghị. `409 PROJECT_CONTENT_CHANGED` nếu bản công khai đã đổi, giữ `409 CHANGE_REQUEST_NOT_PENDING` cho lần quyết định lặp. Nếu mã của địa chỉ đề nghị không còn hợp lệ với catalog hiện tại, trả `409 PROJECT_CONTENT_CHANGED` yêu cầu gửi lại. |
| `POST /api/agent/chat` | Giữ request/response ngoài của API Agent. User có quyền dùng `findProjects`. Địa danh mơ hồ trả kết quả làm rõ theo shape hiện có. |

`ProjectAddressInput = {provinceCode:string,wardCode:string,detail:string}`. Format mã `^[0-9]{2}$` và `^[0-9]{5}$`. `detail` bắt buộc, trim 1–200 ký tự. `ProjectAddressView = {provinceCode,provinceName,wardCode,wardName,detail:string|null}`. Mã đã đúng format nhưng không tồn tại hoặc không cùng cặp trả `422 VALIDATION_FAILED` với `details.address.provinceCode` hoặc `details.address.wardCode` theo dạng khóa chuỗi. Body thiếu field bắt buộc/sai kiểu, mã sai format hoặc detail sai giới hạn trả `400 BAD_REQUEST` qua middleware Zod hiện hành. Khi tạo/sửa dự án, FE gửi object `address`. Các caller hiện vẫn đọc `location` từ response.

### Ma trận quyền

| Vai | Đọc danh mục | Ghi hoặc gửi địa chỉ | Duyệt địa chỉ |
|---|---|---|---|
| Guest | Có | API mutation yêu cầu đăng nhập | API mutation yêu cầu đăng nhập |
| User | Có | Tạo dự án; sửa/gửi hồ sơ của mình khi trạng thái cho phép; gửi/rút đề nghị của mình | Giữ quy tắc quyền hiện hành |
| Verifier | Có | Giữ quy tắc quyền hiện hành | Duyệt/trả hồ sơ và đề nghị đủ quyền; backend tiếp tục kiểm xung đột lợi ích và trạng thái |
| Admin | Có | Giữ quyền quản trị hiện hành | Giữ quy tắc vai trò xác minh hiện hành |

Ví dụ body tạo dự án với địa chỉ chuẩn. Dùng mã phường Linh Xuân `26800` trong danh mục tham chiếu. [Bảng mã cấp xã chính thức](https://congbaocdn.chinhphu.vn/CongBaoCP/VanBan/2025/6/45430/57441-1-2025921-92219-2025-qd-ttg.pdf#page=45)

```json
{
  "name": "Góp nước cho điểm hỗ trợ cộng đồng",
  "goal": "Chuẩn bị nước uống cho người tham gia tại điểm hỗ trợ cộng đồng.",
  "beneficiaryGroup": "Người tham gia tại điểm hỗ trợ cộng đồng",
  "startDate": "2026-12-20",
  "endDate": "2026-12-23",
  "address": {
    "provinceCode": "79",
    "wardCode": "26800",
    "detail": "Trường UTE, cổng chính"
  },
  "needItems": [{"kind": "goods", "label": "Nước uống", "unit": "thùng", "targetQty": 10}]
}
```

Ví dụ body đề nghị đổi địa điểm dự án công khai

```json
{
  "address": {
    "provinceCode": "79",
    "wardCode": "26800",
    "detail": "Trường UTE, cổng chính"
  }
}
```

Ví dụ các field địa điểm trong `ProjectDetail` sau khi duyệt

```json
{
  "location": "Trường UTE, cổng chính, Phường Linh Xuân, Thành phố Hồ Chí Minh",
  "address": {
    "provinceCode": "79",
    "provinceName": "Thành phố Hồ Chí Minh",
    "wardCode": "26800",
    "wardName": "Phường Linh Xuân",
    "detail": "Trường UTE, cổng chính"
  }
}
```

Ví dụ kết quả lỗi khi gửi xác minh nháp cũ thiếu địa chỉ

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Dữ liệu dự án chưa hợp lệ.",
    "details": {
      "address": "Hãy bổ sung địa chỉ trước khi gửi xác minh."
    }
  }
}
```

## 4. Checklist triển khai và kiểm chứng

### Bước 1 · Danh mục, DTO và contract

- [x] Cập nhật `docs/api-contract.md` trước logic BE. Liên kết [SCRUM-22](https://phaman0301.atlassian.net/browse/SCRUM-22), [SCRUM-23](https://phaman0301.atlassian.net/browse/SCRUM-23), [SCRUM-32](https://phaman0301.atlassian.net/browse/SCRUM-32) và [SCRUM-33](https://phaman0301.atlassian.net/browse/SCRUM-33) là các luồng hiện có chịu ảnh hưởng. Ghi rõ field, format, quyền, lỗi, ví dụ và thời điểm yêu cầu caller ghi chuyển sang DTO mới.
- [x] Tạo `packages/domain/src/administrative-areas.ts` và dữ liệu phiên bản trong `packages/domain/src/data/administrative-areas.ts`. Cung cấp `getProvince(code)`, `getWard(code)`, `listWards(provinceCode)`, `resolveSearchLocation(text)` và `resolveLegacyAddress(text)`. Kiểm mã duy nhất, giữ số 0 đầu, mã cha tồn tại, alias va chạm và số liệu đầu vào khớp nguồn.
- [x] Tạo `packages/domain/src/project-address.ts` với `ProjectAddressInput`, `ProjectAddressView`, `ProjectLocationSnapshot`, validation địa chỉ, ghép địa chỉ hiển thị và kiểm tính đầy đủ. Trong `types.ts`, thêm projection đọc và DTO ghi HTTP `ProjectWriteInput`. Giữ `ProjectInput` cho dữ liệu nội bộ sau chuẩn hóa. Trong `change-request.ts` và `project-changes.ts`, thống nhất kiểu patch ghi, kiểu snapshot trả về và kiểu lưu tương thích để BE và FE dùng chung.
- [x] Viết `administrative-areas.test.ts` và `project-address.test.ts`, trước tiên chạy đỏ cho cặp tỉnh/phường sai, mã đầu 0, `HCM`/tên đầy đủ, địa danh trùng, và từ viết tắt xuất hiện trong tên cơ sở nhưng không có phần hành chính chắc chắn. Chạy `npm.cmd test -w @gomnang/domain` sau khi triển khai.

**Kiểm chứng.** Đã đối chiếu 34 tỉnh/thành, 3.321 đơn vị cấp xã và checksum của catalog. Bổ sung chỉ mục 696 quận/huyện và 63 tỉnh/thành trước 01/07/2025 để nhận diện tên cũ, suy ra cấp tỉnh khi nhất quán. Các ca domain chạy qua.

### Bước 2 · Schema DB, đọc và ghi dự án

- [x] Thêm hai cột cùng CHECK trong `be/src/infrastructure/database/schema.ts`; sinh SQL, snapshot và journal bằng `npm.cmd run db:generate -w gomnang-api -- --name project_address`. Dự kiến `0041` nếu journal vẫn ở `0040`. Thêm kiểm nâng PGlite từ schema cũ có dữ liệu dự án, xác minh bản ghi và quyền đọc cũ.
- [x] Tạo `be/src/modules/projects/project-locations.route.ts` cho hai GET danh mục. Gắn vào `be/src/app.ts`. Viết ca HTTP kiểm cả truy cập Guest, mã tỉnh sai và danh sách phường đúng cha.
- [x] Sửa `projects.schema.ts`, dùng middleware Zod hiện có, `projects.controller.ts` và `projects.service.ts` để nhận DTO mới, kiểm quyền, kiểm cặp mã và chuẩn hóa trước khi ghi. Sửa `projects.repository.ts`, `projects.mapper.ts` và `packages/domain/src/views.ts` để ghi/đọc hai cột và trả projection địa chỉ. Review các caller đọc `location` như chi tiết, danh sách, assessment, RAG index và màn tạo ca.
- [x] Tạo runner `be/scripts/backfill-project-address.ts` theo quy tắc preview/apply ở mục 2. Kiểm chạy lặp, giữ chuỗi địa chỉ cũ, bỏ qua dòng bị sửa trong lúc chạy, hồ sơ cũ còn nguyên và địa chỉ mơ hồ còn thiếu mã. Kiểm chỉ trên DB local/cô lập trong bước này.
- [x] Thêm/sửa test tại `be/tests/integration/project-submissions.test.ts` và `public-projects.test.ts` cho create/update, DTO legacy đọc được và người lạ không ghi được. Giữ các fixture nhập thẳng DB để kiểm đường legacy. Rà các test/API caller đang gửi `location` và chuyển mutation hiện hành sang DTO mới.

**Kiểm chứng.** PGlite nâng đến migration `0041_project_address` và đọc được dự án cũ. Preview trên 4 bản ghi kiểm thử có 2 `ward_known` (50%, một dòng còn thiếu chi tiết), 1 `province_only` (25%) và 1 `unknown` (25%). Apply ghi đúng 2 dòng. Chạy lại ghi 0 dòng. Điều kiện so chuỗi cũ ngăn ghi đè một địa chỉ đã sửa. Khi chạy CLI preview trên 3 dự án seed trong một DB riêng, 2 dòng suy ra được cấp tỉnh và 1 dòng còn mơ hồ. CLI ghi 0 dòng.

### Bước 3 · Gửi xác minh và đề nghị sửa địa chỉ

- [x] Trong `verification.service.ts`, kiểm địa chỉ đã lưu trước khi nộp hoặc nộp lại. Cập nhật `verification.repository.ts` và `packages/domain/src/verification.ts` để snapshot mới có mã, tên, chi tiết và `schemaVersion=2` nếu phiên bản hiện hành vẫn là 1. Đọc snapshot cũ theo shape hiện có. Giữ đường duyệt hồ sơ đang chờ không có mã.
- [x] Trong `project-changes.schema.ts`, nhận patch địa chỉ. Trong `project-changes.service.ts`, bổ sung kiểm dự án legacy khi gửi mới, tạo bản chụp trước/sau, nhận ra thay đổi chỉ bổ sung mã và revalidate khi duyệt dưới khóa dự án. Trong `project-changes.repository.ts`, cập nhật đồng thời `location`, `wardCode`, `addressDetail` khi duyệt; giữ dữ liệu từng ca. Kiểm nhánh duyệt đề nghị cũ không có nhóm địa chỉ.
- [x] Mở rộng `be/tests/integration/project-submissions.test.ts`, `verification-history.test.ts` và `project-change-requests.test.ts`: nháp cũ bị chặn nộp và nộp lại tới khi bổ sung; hồ sơ cũ đang chờ vẫn duyệt; địa chỉ mới có trong snapshot; đề nghị mới chỉ công khai sau duyệt; từ chối/rút giữ địa chỉ cũ; review lặp/chủ tự duyệt không áp thay đổi; xung đột địa chỉ khi duyệt; địa điểm ca không đổi. Chạy `node --test be/tests/integration/project-submissions.test.ts be/tests/integration/verification-history.test.ts be/tests/integration/project-change-requests.test.ts`.

**Kiểm chứng.** HTTP PGlite xác nhận bản chụp mới có phiên bản 2, hồ sơ cũ và đề nghị cũ đã gửi vẫn duyệt được. Kiểm từ chối, rút, duyệt lặp, xung đột địa chỉ, quyền của chủ và bảo toàn điểm tập kết riêng.

### Bước 4 · Widget địa chỉ và đối chiếu BE/FE

- [x] Tạo `fe/src/presentation/modules/projects/components/ProjectAddressFields.tsx`, dùng lại component chọn và Field của form. Đổi tỉnh thì xóa phường cũ; bỏ response tải phường đến muộn; giữ nội dung đã nhập khi lỗi mạng. Hiện hint địa chỉ cũ và lỗi đúng trường. Tải lại dữ liệu dự án đã chuẩn hóa khi mở sửa.
- [x] Gắn vào `ProjectForm.tsx`, `hooks/use-project-form.ts`, `types/project-form.ts`, qua các trang tạo và sửa hiện có, và form `ChangeRequestPanel.tsx`. Cập nhật `fe/src/libs/api/contracts.ts`, `http/projects.ts`, `http/index.ts`, `api/index.ts` và nhánh mock `projects.ts`, `change-requests.ts` cùng barrel hiện có. Rà flow lưu/gửi xác minh trong mock để lỗi địa chỉ và snapshot khớp HTTP. Dùng dữ liệu danh mục gói theo bản cho mock.
- [x] Trong `ChangeRequestQueue.tsx` và phần lịch sử của `ChangeRequestPanel.tsx`, hiển thị **Địa điểm trước / sau**. Rà `SubmissionHistory.tsx` để xem đúng địa chỉ đã nộp. Với form tạo ca, kiểm logic gợi ý điểm tập kết từ form hiện tại, còn ca đã lưu giữ dữ liệu của ca.
- [x] Cập nhật `fe/e2e/project-flow.spec.ts`: tạo với bộ chọn, đổi tỉnh sau khi chọn phường, chặn gửi nháp legacy thiếu địa chỉ rồi lưu và gửi được, chủ đề nghị đổi địa chỉ, verifier đọc hai giá trị và duyệt, khách thấy địa chỉ cũ trước duyệt và địa chỉ mới sau duyệt. Kiểm màn 375 px và TypeScript của cả hai chế độ HTTP/mock.

**Kiểm chứng.** Playwright ở 375 px đi qua luồng tạo, mở sửa, API danh mục lỗi và thử lại, bỏ phản hồi tải phường cũ, nháp cũ bổ sung địa chỉ rồi gửi xác minh, verifier so sánh và duyệt, khách thấy địa chỉ mới sau duyệt. Cả hai chế độ HTTP và mock qua kiểm TypeScript.

### Bước 5 · Tìm dự án theo địa điểm trong Agent

- [x] Trong `chat.tools.ts`, cập nhật mô tả `findProjects`, chuẩn hóa địa danh và lọc ứng viên trước giới hạn 5. Tái sử dụng đường đọc public và `confirmPublicProjects`. Trong `chat.agent.ts`, chuyển kết quả cần làm rõ địa danh thành response `clarification`. Kiểm giới hạn quyền của tool và lựa chọn dự án giữa các lượt.
- [x] Mở rộng `be/tests/integration/agent-chat.test.ts` bằng dữ liệu có một dự án mã Linh Xuân, một dự án legacy `Quận Gò Vấp, TP.HCM` chưa có mã phường, và một dự án ngoài TP.HCM. Hỏi `HCM`, `Hồ Chí Minh`, `TP.HCM` cho cùng tập kết quả; hỏi phường Linh Xuân chỉ nhận đúng mã; tên khu vực cũ hoặc phường trùng phát sinh câu hỏi làm rõ; địa chỉ mơ hồ, dự án bị ẩn/xóa không lọt vào kết quả. Soát fixture `fe/e2e/agent-model.ts` và `agent-flow.spec.ts` cho đường đã qua Guard và phân tách `keyword` / `location`.
- [x] Chạy BE mục tiêu bằng `node --test be/tests/integration/agent-chat.test.ts be/tests/integration/public-projects.test.ts`. Smoke với model thật local khi sẵn sàng bằng cả ba cách viết trong báo lỗi trước. Ghi riêng quyết định Judge, đối số tool đã kiểm và số dự án khớp. Nếu lượt dừng ở Guard, ghi nhận tại tầng Guard và dùng ca tool trực tiếp để kiểm kết quả bộ lọc.

**Kiểm chứng.** Trong test tích hợp, cả ba alias TP.HCM khớp 3 dự án công khai của bộ dữ liệu kiểm thử và tìm phường Linh Xuân khớp 1 dự án đã lưu mã. Model thật trên PGlite cô lập cho cả ba câu qua Classifier với `SAFE`. Judge báo `GUARD_TIMEOUT` sau 35,413 s, 35,255 s và 35,257 s, trước lượt gọi Agent và tool. Gọi trực tiếp tool với trường `location` bằng từng alias trên cùng DB smoke cho cùng 2 dự án mẫu.

### Bước 6 · Tích hợp, dữ liệu cũ và bàn giao

- [x] Chạy `npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run build` và `npm.cmd run test:e2e -- e2e/project-flow.spec.ts e2e/agent-flow.spec.ts`. Giữ test bộ lọc web hiện hành. Soát cross-check contract, Zod, DTO, model tool, HTTP/mock caller và preview migration.
- [x] Ghi kết quả đã kiểm local, tỷ lệ backfill theo nhóm và các mức dữ liệu mơ hồ. Trong mục giai đoạn 2, chốt triển khai BE/FE cùng contract ghi mới, áp migration trước startup BE theo journal và preview dữ liệu trước khi backfill DB dùng chung. Migration và backfill đã kiểm trên PGlite cô lập. Tỷ lệ của DB dùng chung sẽ có sau khi chạy preview trên target đó.
- [x] Cập nhật `docs/api-contract.md` và `AI_USAGE.md` theo kết quả thực tế. Chạy `graphify update .` sau lần sửa cuối, kiểm kết quả và ghi lỗi/cảnh báo nếu có.

**Kiểm chứng.** `npm.cmd test` qua 460/460 ca gồm 91 domain, 318 backend và 51 frontend. Typecheck và build production qua. Hai bộ Playwright `project-flow` và `agent-flow` qua 24/24 ca trên Chrome và PGlite. Contract và hai request tạo/sửa trong Postman đã dùng DTO ghi mới.

Graphify cập nhật graph mã nguồn thành công. Công cụ bỏ qua 42 tệp SQL vì môi trường thiếu `tree_sitter_sql` và ghi nhận 44 tệp mã không sinh ký hiệu. Migration SQL được kiểm trực tiếp trên PGlite.

### Áp migration lên Supabase dùng chung ngày 10/12/2026

- Journal từ 41/42 lên 42/42 trong cùng giao dịch với `0041_project_address`. Hai cột nullable và hai CHECK đã có. Checksum dữ liệu gốc của 42 dự án, RLS và quyền bảng `projects` khớp trước và sau khi ghi. Bản sao lưu hai bảng `projects` và journal đã kiểm mục lục archive, lưu ở `be/.data/address-backups/0041-2026-12-10T03-12-56-631Z/projects-journal.dump`.
- Preview đọc 33 dự án chưa xóa. Nhóm `ward_known` có 0, nhóm `province_only` có 31 và nhóm `unknown` có 2 dòng. Hai dòng chưa nhận diện đều thuộc `unrecognized`. Không phát sinh cập nhật địa chỉ cũ.
- Kiểm từ kết nối mới qua `openDb` đạt kiểm tra journal. Repository đọc được 25 dự án công khai và 12 dòng trong tập này xác định thuộc TP.HCM từ địa chỉ legacy. Đây là kiểm đường đọc PostgreSQL của mã BE hiện tại. Phát hành BE/FE là một bước riêng.

## 5. Điểm cần đối chiếu khi duyệt

- **Địa danh trùng tên** · `Gò Vấp` có thể chỉ phường hiện hành hoặc khu vực quận cũ. Tool cần hỏi rõ phạm vi thay vì gán nhầm.
- **Mã cũ chưa đầy đủ** · Một bản ghi có mã phường do backfill và thiếu địa chỉ chi tiết vẫn cần bổ sung khi sửa hoặc nộp.
- **Duyệt dữ liệu đã gửi** · Cả hồ sơ xác minh và đề nghị sửa cũ vẫn duyệt được theo bản chụp hiện có. Đề nghị mới với dự án cũ chưa có đủ địa chỉ phải bổ sung ngay khi gửi.
- **Thay đổi giữa lúc chờ** · Khi địa chỉ gốc đổi sau lúc gửi đề nghị, việc duyệt cần báo xung đột. Giữ địa điểm từng ca và audit hiện hành.
- **Tách lỗi Guard khỏi tìm kiếm** · Một câu hỏi có thể bị Judge yêu cầu làm rõ trước khi tool được gọi. Ca kiểm bộ lọc theo mã và ca chạy thật phải báo kết quả riêng.
