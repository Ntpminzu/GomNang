# Vietnamese prompt classifier

Python 3.13, CPU only. Không có database, tools hoặc credential ứng dụng.

## Source (Windows PowerShell)

Chạy từ thư mục này:

```powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install --extra-index-url https://download.pytorch.org/whl/cpu -r requirements-windows.lock
.venv/Scripts/python.exe -m guard_service.prepare --cache-dir .cache/huggingface --manifest model-manifest.json
.venv/Scripts/python.exe -m uvicorn guard_service.app:app --host 127.0.0.1 --port 4010 --workers 1 --no-access-log
```

Linux: dùng `.venv/bin/python` và `requirements-linux.lock`. Model revision đã pin trong `model-manifest.json`; prepare tải đúng revision đó, không tự nâng cấp main. Normal runtime chỉ dùng cache offline, không tải trong request. Không dùng package Python global.

`GET /health/live` báo process sống; `/health/ready` chỉ 200 khi model đã nạp. `/classify` nhận `{texts:[{id:"current",role:"user",content:"..."},...]}`; history IDs `history:0` đến `history:7`. Bản API dùng JSON có dấu ngoặc kép chuẩn. Response chỉ có model/revision/nhãn/điểm/count theo từng turn/window; không echo nội dung.

Mỗi cửa sổ tối đa 512 token (gồm special tokens), overlap 64, tối đa 64 windows/request. Score luôn của lớp INJECTION, không phải confidence của nhãn trả về. SAFE vẫn phải được Judge kiểm theo policy GomNang. Không có classifier-only fallback khi service lỗi.

Một CPU inference tại một thời điểm. Hủy HTTP không hủy được ngay phép tính trong thread; slot chỉ rảnh khi phép tính kết thúc. `GUARD_CPU_THREADS` mặc định 4, có thể thử 2 trên máy yếu; phải đo lại trước khi kết luận nhanh hơn.

## Tests

Từ repo root: `services/prompt-guard/.venv/Scripts/python.exe -m unittest discover -s services/prompt-guard/tests -p "test_*.py"`. Unit tests không tải model hay truy cập mạng. Docker target `test` chạy cùng suite trên Linux; target `runtime` không chứa tests. Cache/venv không commit.
