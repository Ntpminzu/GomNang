/** Nội dung công khai dùng chung cho trang /help và chỉ mục RAG. */
type HelpArticle = {
  anchor: string
  title: string
  summary: string
  steps: readonly string[]
}

type HelpQuestion = {
  anchor: string
  question: string
  answer: string
  articleAnchor: string
}

export const HELP_TOPICS = [
  {
    title: 'Tìm dự án',
    description: 'Tìm theo tên, địa điểm hoặc nhóm thụ hưởng.',
    articles: [{
      anchor: 'find-projects',
      title: 'Hướng dẫn tìm dự án công khai',
      summary: 'Trang Khám phá dự án hiển thị các dự án công khai. Bạn có thể tìm theo tên, xem danh sách và mở chi tiết khi chưa đăng nhập.',
      steps: [
        'Mở Khám phá dự án. Nhập tên, địa điểm hoặc nhóm thụ hưởng. Ví dụ, thử “Hồ Chí Minh” hoặc “TP.HCM”.',
        'Dùng bộ lọc để thu hẹp kết quả. Nếu không thấy dự án, chọn Xoá bộ lọc rồi thử từ khóa ngắn hơn.',
        'Mở dự án để xem trạng thái, thời gian, mục tiêu và các hạng mục trong tab Nhu cầu. Kiểm tra hạng mục còn nhận trước khi góp.',
      ],
    }],
  },
  {
    title: 'Góp tiền',
    description: 'Xem thông tin chuyển khoản, gửi ảnh bill và theo dõi xác nhận.',
    articles: [{
      anchor: 'money-contributions',
      title: 'Cách góp tiền và gửi ảnh bill',
      summary: 'Đăng nhập và mở hạng mục tiền của dự án đang nhận đóng góp.',
      steps: [
        'Trong tab Nhu cầu, chọn Xem hướng dẫn chuyển khoản nếu nút xuất hiện. Kiểm tra ngân hàng, chủ tài khoản, số tài khoản và nội dung chuyển. Nếu chưa có thông tin nhận tiền, hãy kiểm tra lại với người điều phối trước khi chuyển.',
        'Trước khi gửi, che thông tin cá nhân không cần thiết trên bill. Ảnh nộp mới nhất có thể công khai khi khoản góp được xác nhận và dự án còn công khai, kể cả khi bạn chọn ẩn danh.',
        'Sau khi chuyển, chọn Tôi đã góp tiền. Nhập số tiền bằng VND, ví dụ 125000 hoặc 125.000. Chọn ảnh rồi bấm Gửi ảnh bill.',
        'Mở Việc của tôi để theo dõi hoặc nộp lại ảnh khi được yêu cầu. Khoản tiền chỉ lên tiến độ sau khi người điều phối xác nhận đã nhận.',
      ],
    }],
  },
  {
    title: 'Góp hiện vật hoặc công sức',
    description: 'Cam kết theo hạng mục, đăng ký ca và báo đã bàn giao.',
    articles: [{
      anchor: 'contribute',
      title: 'Cam kết đóng góp',
      summary: 'Người dùng đã đăng nhập có thể góp hiện vật hoặc công sức cho dự án đang nhận đóng góp và có hạng mục phù hợp.',
      steps: [
        'Mở tab Nhu cầu của dự án. Chọn Nhận phần này ở hạng mục muốn góp hoặc Đăng ký ca nếu hạng mục có ca công sức.',
        'Nhập số lượng bạn có thể góp rồi bấm Xác nhận cam kết. Mở tab Đóng góp hoặc Việc của tôi để tìm lại cam kết.',
        'Khi đã bàn giao hiện vật hoặc hoàn thành phần công sức, bấm Đã bàn giao và ghi chú nếu cần. Người điều phối xác nhận sau khi kiểm tra thực tế.',
      ],
    }],
  },
  {
    title: 'Tạo và quản lý dự án',
    description: 'Từ bản nháp và xác minh đến xử lý đóng góp, chỉnh sửa hoặc huỷ dự án.',
    articles: [{
      anchor: 'create-project',
      title: 'Cách tạo dự án',
      summary: 'Bạn cần đăng nhập trước khi tạo dự án. Trên thanh điều hướng, chọn Tạo dự án. Người tạo là người điều phối và dự án được lưu ở trạng thái bản nháp.',
      steps: [
        'Nhập tên, mục tiêu, địa điểm, thời gian và nhóm thụ hưởng. Thêm ít nhất một hạng mục nhu cầu có số lượng và đơn vị cụ thể.',
        'Điền thông tin nhận tiền nếu dự án kêu gọi tiền. Bấm Tạo bản nháp dự án và mở lại từ Việc của tôi nếu cần sửa trước khi gửi.',
      ],
    }, {
      anchor: 'verify-project',
      title: 'Xác minh và công khai dự án',
      summary: 'Người điều phối gửi bản nháp để xác minh. Dự án xuất hiện trong danh sách công khai sau khi được duyệt.',
      steps: [
        'Mở bản nháp, kiểm tra nội dung rồi chọn Gửi xác minh. Nếu còn mục thiếu, chọn Sửa dự án, bổ sung rồi gửi lại.',
        'Nếu hồ sơ bị trả lại, đọc lý do trên chi tiết dự án, chỉnh thông tin và chọn Gửi xác minh lại.',
      ],
    }, {
      anchor: 'manage-project',
      title: 'Xử lý đóng góp và thay đổi dự án',
      summary: 'Người điều phối xử lý đóng góp, cập nhật và thu chi từ chi tiết dự án mình quản lý.',
      steps: [
        'Mở Đối soát để kiểm tra ảnh bill và sao kê. Chọn Xác nhận khi giao dịch khớp số đã khai báo, hoặc ghi lý do khi cần người góp bổ sung. Với hiện vật hoặc công sức, kiểm tra trong tab Đóng góp rồi chọn Xác nhận đã nhận khi đủ điều kiện.',
        'Khi dự án đang kêu gọi hoặc đang thực hiện, chọn Đề nghị sửa nếu nút khả dụng. Gửi phần cần đổi và theo dõi kết quả. Mỗi lần chỉ có một đề nghị chờ, và thông tin công khai cập nhật sau khi duyệt.',
        'Nếu phải dừng dự án, chọn Huỷ dự án khi thao tác này khả dụng. Ghi lý do và phương án xử lý nếu dự án đã nhận tiền hoặc hiện vật được xác nhận.',
      ],
    }],
  },
  {
    title: 'Tài khoản và Việc của tôi',
    description: 'Đăng ký, đăng nhập và theo dõi việc đang chờ.',
    articles: [{
      anchor: 'my-account',
      title: 'Tài khoản và Việc của tôi',
      summary: 'Việc của tôi là nơi xem dự án bạn quản lý, đóng góp đã gửi và những việc cần xử lý.',
      steps: [
        'Mở Đăng nhập. Nếu chưa có tài khoản, chọn Đăng ký miễn phí. Bạn có thể đăng nhập bằng email và mật khẩu hoặc dùng Google nếu nút Đăng nhập bằng Google xuất hiện.',
        'Sau khi đăng nhập, mở Việc của tôi. Xem mục Cần bạn xử lý để mở nhanh cam kết cần bàn giao hoặc hồ sơ cần gửi xác minh.',
        'Xem khoản góp tiền và mục Đóng góp của tôi để kiểm tra trạng thái các lần đã góp.',
      ],
    }],
  },
  {
    title: 'Thu chi và chứng từ',
    description: 'Đọc số thu, số chi, số dư và xem chứng từ.',
    articles: [{
      anchor: 'project-ledger',
      title: 'Xem thu chi và chứng từ',
      summary: 'Thu chi hiển thị tiền đã xác nhận, khoản chi có hiệu lực và số dư theo từng hạng mục. Số dư bằng thu trừ chi.',
      steps: [
        'Mở dự án công khai, vào tab Thu chi và chọn Xem chứng từ ở khoản chi có chứng từ công khai.',
        'Nếu bạn là người điều phối và nút Ghi khoản chi khả dụng, mở biểu mẫu, chọn quỹ VND còn số dư, nhập số tiền và mục đích, rồi tải chứng từ ảnh hoặc PDF tối đa 3 MB. Bấm Ghi khoản chi để lưu.',
        'Che thông tin cá nhân trước khi tải chứng từ công khai. Khoản chi có hiệu lực được tính vào số dư sau khi lưu.',
      ],
    }],
  },
  {
    title: 'Báo cáo dự án',
    description: 'Gửi phản ánh về dự án và theo dõi kết quả.',
    articles: [{
      anchor: 'report-project',
      title: 'Báo cáo dự án và theo dõi kết quả',
      summary: 'Bạn có thể báo cáo dự án công khai của người khác khi đã đăng nhập bằng tài khoản người dùng.',
      steps: [
        'Mở chi tiết dự án, chọn Báo cáo dự án và chọn loại báo cáo.',
        'Mô tả vấn đề trong 10–1000 ký tự rồi chọn Gửi báo cáo. Chủ dự án không thấy ai gửi.',
        'Mở Báo cáo của tôi từ menu để theo dõi trạng thái và kết quả xử lý.',
      ],
    }],
  },
  {
    title: 'Trợ lý Gom Nắng',
    description: 'Hỏi cách sử dụng hoặc thông tin dự án và mở nguồn trích dẫn.',
    articles: [{
      anchor: 'gomnang-assistant',
      title: 'Hỏi Trợ lý Gom Nắng',
      summary: 'Bạn có thể hỏi trợ lý về cách dùng Gom Nắng và thông tin dự án trong phạm vi quyền của mình.',
      steps: [
        'Bấm Mở trợ lý GOM NẮNG. Hỏi một việc cụ thể, ví dụ “Tôi đã chuyển tiền rồi, gửi ảnh bill ở đâu?”.',
        'Bấm nguồn bên dưới câu trả lời để mở bài hướng dẫn, FAQ hoặc trang dự án liên quan. Vào trang dự án để kiểm tra tiến độ đang hiển thị.',
        'Nếu trợ lý chưa tìm được thông tin, thử ghi rõ tên dự án hoặc thao tác bạn muốn làm.',
      ],
    }],
  },
] as const satisfies readonly { title: string; description: string; articles: readonly HelpArticle[] }[]

export const HELP_FAQ_GROUPS = [
  {
    title: 'Góp tiền',
    questions: [
      { anchor: 'faq-da-chuyen-tien', question: 'Tôi đã chuyển tiền rồi, làm gì tiếp?', answer: 'Mở lại hạng mục đã góp và chọn Tôi đã góp tiền. Nhập số tiền đã chuyển, chọn ảnh bill và bấm Gửi ảnh bill.', articleAnchor: 'money-contributions' },
      { anchor: 'faq-tien-chua-len-tien-do', question: 'Vì sao khoản góp chưa hiện trong tiến độ?', answer: 'Khoản tiền chỉ được tính vào tiến độ sau khi người điều phối xác nhận đã nhận. Mở Việc của tôi để xem trạng thái và bổ sung ảnh nếu được yêu cầu.', articleAnchor: 'money-contributions' },
      { anchor: 'faq-loi-gui-bill', question: 'Nhập số tiền hoặc tải ảnh bill bị lỗi thì làm sao?', answer: 'Thử nhập lại số tiền bằng chữ số, ví dụ 125000. Khi sửa định dạng số tiền, ảnh đã chọn vẫn được giữ. Nếu lỗi nằm ở ảnh, chọn lại ảnh và làm theo thông báo tại ô tải lên.', articleAnchor: 'money-contributions' },
      { anchor: 'faq-khong-thay-nut-gop-tien', question: 'Vì sao tôi không thấy nút Tôi đã góp tiền?', answer: 'Kiểm tra bạn đã đăng nhập bằng tài khoản người dùng và đang mở đúng hạng mục tiền của dự án còn nhận đóng góp. Nút phụ thuộc vào quyền của bạn và tình trạng hạng mục.', articleAnchor: 'money-contributions' },
      { anchor: 'faq-ai-xem-duoc-anh-bill', question: 'Ai xem được ảnh bill tôi gửi?', answer: 'Khi khoản góp chờ xác nhận, ảnh bill chỉ người góp và người điều phối xem được. Khi xác nhận, ảnh lần nộp mới nhất có thể được mở trên dự án công khai. Tuỳ chọn ẩn danh chỉ ẩn tên hiển thị, nên hãy che thông tin cá nhân không cần thiết trước khi tải ảnh.', articleAnchor: 'money-contributions' },
    ],
  },
  {
    title: 'Hiện vật và công sức',
    questions: [
      { anchor: 'faq-cho-xac-nhan-ban-giao', question: 'Tôi đã bấm Đã bàn giao, khi nào được xác nhận?', answer: 'Người điều phối xác nhận sau khi kiểm tra bàn giao thực tế. Mở tab Đóng góp hoặc Việc của tôi để xem trạng thái cam kết.', articleAnchor: 'contribute' },
      { anchor: 'faq-cam-ket-va-xac-nhan', question: 'Cam kết và xác nhận đã nhận khác nhau thế nào?', answer: 'Cam kết ghi phần bạn dự định góp. Đã bàn giao là lúc bạn báo đã thực hiện. Đã xác nhận là lúc người điều phối ghi nhận đã nhận.', articleAnchor: 'contribute' },
      { anchor: 'faq-huy-cam-ket', question: 'Tôi xem hoặc huỷ cam kết ở đâu?', answer: 'Mở Việc của tôi để tìm cam kết rồi vào tab Đóng góp của dự án. Chọn Huỷ cam kết khi cam kết còn đủ điều kiện và nút này xuất hiện.', articleAnchor: 'contribute' },
      { anchor: 'faq-dang-ky-ca', question: 'Tôi đăng ký một ca công sức thế nào?', answer: 'Trong tab Nhu cầu, tìm hạng mục có ca phù hợp với thời gian của bạn, bấm Đăng ký ca rồi nhập số lượng và gửi cam kết.', articleAnchor: 'contribute' },
    ],
  },
  {
    title: 'Tạo và quản lý dự án',
    questions: [
      { anchor: 'faq-du-an-bi-tra-lai', question: 'Dự án bị trả lại thì xem lý do và gửi lại ở đâu?', answer: 'Mở chi tiết bản nháp để đọc lý do, chọn Sửa dự án, lưu các mục đã bổ sung rồi chọn Gửi xác minh lại.', articleAnchor: 'verify-project' },
      { anchor: 'faq-du-an-chua-cong-khai', question: 'Vì sao dự án của tôi chưa công khai?', answer: 'Mở Việc của tôi để xem trạng thái. Bản nháp cần được gửi xác minh. Khi đang chờ, dự án sẽ xuất hiện công khai sau khi người xác minh duyệt.', articleAnchor: 'verify-project' },
      { anchor: 'faq-sua-du-an-cong-khai', question: 'Dự án đã công khai rồi, tôi sửa thế nào?', answer: 'Người điều phối có thể chọn Đề nghị sửa khi dự án đang kêu gọi hoặc đang thực hiện, còn hiển thị và chưa có đề nghị chờ duyệt. Thông tin công khai cập nhật sau khi đề nghị được duyệt.', articleAnchor: 'manage-project' },
      { anchor: 'faq-xac-nhan-khoan-gop', question: 'Tôi xác nhận khoản góp ở đâu?', answer: 'Người điều phối dùng tab Đối soát cho khoản góp tiền và tab Đóng góp cho hiện vật hoặc công sức. Kiểm tra giao dịch hoặc bàn giao thực tế trước khi xác nhận.', articleAnchor: 'manage-project' },
      { anchor: 'faq-ghi-khoan-chi', question: 'Tôi ghi khoản chi và đính kèm chứng từ thế nào?', answer: 'Người điều phối mở Thu chi của dự án đang công khai hoặc đang thực hiện. Khi có quỹ VND còn số dư và không còn khoản chi cũ chờ duyệt, chọn Ghi khoản chi, điền thông tin và tải chứng từ ảnh hoặc PDF tối đa 3 MB.', articleAnchor: 'project-ledger' },
    ],
  },
  {
    title: 'Tìm dự án, tài khoản và hỗ trợ',
    questions: [
      { anchor: 'faq-khong-tim-thay-du-an', question: 'Vì sao tôi tìm không thấy dự án?', answer: 'Thử chọn Xoá bộ lọc và dùng tên hoặc địa điểm ngắn hơn. Danh sách Khám phá dự án chỉ có dự án đã công khai.', articleAnchor: 'find-projects' },
      { anchor: 'faq-viec-cua-toi', question: 'Tôi xem việc đang chờ ở đâu?', answer: 'Đăng nhập rồi chọn Việc của tôi. Mục Cần bạn xử lý đưa bạn đến việc đang chờ, chẳng hạn báo bàn giao hoặc gửi bản nháp xác minh.', articleAnchor: 'my-account' },
      { anchor: 'faq-xem-chung-tu', question: 'Tôi xem thu chi và chứng từ ở đâu?', answer: 'Mở dự án công khai, vào tab Thu chi và chọn Xem chứng từ ở khoản có chứng từ công khai.', articleAnchor: 'project-ledger' },
      { anchor: 'faq-theo-doi-bao-cao', question: 'Tôi theo dõi báo cáo đã gửi thế nào?', answer: 'Đăng nhập bằng tài khoản đã gửi báo cáo và mở Báo cáo của tôi từ menu để xem trạng thái và kết quả xử lý.', articleAnchor: 'report-project' },
      { anchor: 'faq-mo-nguon-tro-ly', question: 'Tôi mở nguồn của trợ lý ở đâu?', answer: 'Bấm liên kết nguồn bên dưới câu trả lời. Liên kết sẽ đưa bạn tới đúng mục hướng dẫn, câu hỏi thường gặp hoặc trang dự án có liên quan.', articleAnchor: 'gomnang-assistant' },
    ],
  },
] as const satisfies readonly { title: string; questions: readonly HelpQuestion[] }[]

export const CHAT_GUIDES = [
  ...HELP_TOPICS.flatMap(({ articles }) => articles.map(({ anchor, title, summary, steps }) => ({
    id: `guide:${anchor}`,
    anchor,
    title,
    text: [summary, ...steps].join(' '),
  }))),
  ...HELP_FAQ_GROUPS.flatMap(({ questions }) => questions.map(({ anchor, question, answer }) => ({
    id: `guide:${anchor}`,
    anchor,
    title: question,
    text: `${question} ${answer}`,
  }))),
]
