# SCRUM-20 — Bằng chứng kiểm chứng

Ngày30/11/2026, nhánh An_feature_scrum20, thay đổi chưa commit so với nền7ace692. An chốt1A/2A/3A rồi duyệt kế hoạch, schema/DTO/contract cập nhật trước logic BE. Jira20 được chuyển sang In Progress; chưa merge/đóng ticket hoặc nghiệm thu FE21.

## Kết quả thực tế

| Kiểm tra | Kết quả |
| --- | --- |
| npm.cmd test | 261/261: domain66, BE162, FE33; fail0/skipped0. |
| npm.cmd run typecheck | BE và FE đạt, exit0. |
| npm.cmd run build | Next build đạt, exit0; không chạy đồng thời typecheck/build. |
| git diff --check | Đạt. |
| Parse Postman YAML bằng PyYAML | 60/60 file hợp lệ; thêm Guest GET và Reject Project, không có token thật. |
| Review độc lập | Reviewer kiểm callsite raw/full DTO, mask field/audit, reference/queue, COI, payout và reject. Không phát hiện Critical/Important; tự chạy54 tests mới/cũ về domain/HTTP/mock/moderation/SSE đều đạt. Không sửa code. |
| Graphify | Chạy graphify update . sau source cuối; SQL không thay đổi. Graph extractor thiếu tree_sitter_sql, không dùng graph để khẳng định SQL đã được phân tích. |

Các lệnh/test đỏ đã được quan sát trước thay đổi tương ứng: matrix còn cho thủ quỹ đọcdraft; projection/helper chưa có; HTTP chưa có permissions và còn lộ reference; mock chưa có permissions; reject trả404 sau khi draft đã ghi. Sau implementation và cập nhật test expectation theo nghiệp vụ, các checks trên đều đạt.

## Thay đổi và đường đi dữ liệu

ProjectDetailData là DTO nội bộ từ views.toDetail. ProjectDetail bắt buộc có permissions. GET lấy viewer từ auth/session, projects.service.getProject gọi repository.loadVisibleDetail, loader kiểm canViewProject trên row dùng dựng detail, sau đó projectDetailForViewer tạo response đã lọc. Không còn hai chỗ findProject/check rồi mask payout riêng ở service. Project create/update/start/complete/cancel, verification submit/approve/AI và admin detail dùng cùng projection với actor/context thích hợp.

Raw loader còn được contributions/transparency dùng nội bộ để trích một Contribution/Expense/Update; các endpoint đó không trả cả raw ProjectDetailData. Admin context chỉ do server truyền, route đã có requireAdmin. Query context/role giả không tăng quyền.

project-permissions.ts dùng rule nghiệp vụ hiện có. Tách canComplete/Cancel/PostUpdate/RecordExpenseState để tính khả năng mở form mà không giả report/reason/body/amount. Validation request ghi vẫn chạy rule đầy đủ, thứ tự/mã lỗi được giữ. Quyền contribute kiểm có nhu cầu nhận được lượng1; không tạo khoản góp. recordExpense/uploadReceipt cần role hiện tại và có money need; số dư/amount/hạng mục tiếp tục được kiểm khi gửi.

latestAssessment/rejectionReason của người ngoài trảnull; audit nội bộ bị loại và reason của bước công khai xác minh bịnull. Không chỉnh snapshot/audit DB. visibleAssessmentReferences kiểm canViewProject cho từng target dựa viewer, ngoài lọc hidden/deleted của69; mock detail/queue dùng cùng chính sách. Dự ánB được phép mở không tự mở referenceA đã trở về draft.

## Ca kiểm chứng mới và regression

| Nhóm | Chứng minh |
| --- | --- |
| packages/domain/src/project-visibility.test.ts | Matrix6 lifecycle × hidden × guest/user khác/thủ quỹ/verifier/chủ/admin; verifier là chủ vẫn đọc. Public JSON không có sentinel của assessment/reason/audit, key giữnull; raw không đổi; giữ lý do hủy và policy payout. |
| packages/domain/src/project-permissions.test.ts | Tab theo vòng đời/money; guestfalse; admin không tự sửa/duyệt; COI; complete chặn khoản góp treo/chi pending; hidden chặn ghi mới nhưng giữ hủy/duyệt khoản cũ hợp lệ; self contribution/payout/unit/remaining; form tiền và tự duyệt chi. |
| be/tests/integration/project-detail-visibility.test.ts | Express HTTP/PGlite thật: role×lifecycle, hidden/deleted/UUID/token, no-store, field/audit sentinel, admin payoutcontext chống giả, draft reference qua detail/queue, response quyền sau create/update/submit/approve/start/complete, reject ack và verifier GET404 trong khi chủ vẫn thấy lý do/audit. |
| fe/tests/project-visibility.test.ts | Mock cùng permissions/projection, owner hidden, verifier draft404, reference qua queue, reject ack. |
| Tests69 | Regression assessment hidden-reference đổi sang actorowner có quyền xem assessment để không pass giả vì public assessment=null. Race hide đổi điểm inject sang loadVisibleDetail thực, vẫn404. File/SSE/RAG/rollback/concurrency fixture69 giữ đạt trong full suite. |
| Tests API trước đó | Public audit expectation cập nhật chỉ phần công khai, thêm assert chủ còn full audit; reject assert ack và chuyển kiểm reason/audit sang owner. Luồng snapshot22/24 resubmit/immutability vẫn đạt. |

## Ruling: phản hồi reject khi mất quyền đọc

Theo1A, verifier sau reject pending→draft mất quyền đọc draft. Trả full detail sẽ phá policy; trả404 sau commit làm người dùng tưởng thao tác thất bại. Do đó contract/type được cập nhật trước service: POST review reject trả200 {id,status:'draft',accessLost:true}, ReviewProjectResult union ởshared/APIadapter/mock. Approve vẫn200 ProjectDetail theo trạng thái published. Owner đọc đủ lý do/audit, verifier GET404 sau reject. UI ReviewPanel hiện không dùng object trả về mà reload; FE21 phải xử lý ack/404 để bỏ dữ liệu cũ và vềqueue.

## Phạm vi và giới hạn

- Không migration/schemaDB/dependency mới, không kết nối/seed/sửa Supabase trong đợt20. Schema0019/0020 đã triển khai trước đó không thay đổi.
- HTTP kiểm trên PGlite cô lập với fixture AI, không phải provider/deploy/Supabase authenticated smoke. Không xác nhận multi-connection race hoặc chất lượng model thật.
- FE21 chưa triển khai UI permissions, cache cleanup/redirect sau accessLost và chưa được nghiệm thu trình duyệt. Adapter/shared/mock đã đồng bộ; không coi testmock là nghiệm thu UI.
- Claim/assign38, submissions36, lịch sử tài chính41/47/49, ảnh51 và Agent56 giữ phạm vi ticket riêng. Audit contribution/expense giữ hiện trạng. Legacy role thủ quỹ chỉ mất quyền đọc hồ sơ riêng, không bị xóa khỏi dữ liệu hay thay mọi luật tài chính cũ.
- Chính sách payout22/24 giữ riêng với privateDossier: verifier đọc được project công khai vẫn có payout nhưng không có assessment/audit nội bộ; GET thường của admin không là chủ payoutnull, API admin có payout.
- Hai request Postman và [kịch bản](../postman-scrum-20.md) đã viết/parse, chưa đánh dấu thao tác Postman thủ công đã Pass. Người dùng cần chạy lại BE với source mới để test.

[API contract](../api-contract.md), [thiết kế](../superpowers/specs/2026-11-30-scrum-20-design.md), [kế hoạch giải thích file/hàm/biến](../superpowers/plans/2026-11-30-scrum-20.md), [AI_USAGE](../../AI_USAGE.md).
