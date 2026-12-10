import assert from 'node:assert/strict'
import test from 'node:test'
import { postLoginPath, safeNext } from '../src/libs/utils/redirect.ts'

test('safeNext chỉ nhận đường dẫn trong chính trang web', () => {
  assert.equal(safeNext('/projects/1?tab=needs'), '/projects/1?tab=needs')
  for (const bad of [null, '', 'projects/1', 'https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', 'javascript:alert(1)', '/.//evil.example', '/x/..//evil.example']) {
    assert.equal(safeNext(bad), '/', String(bad))
  }
})

test('Verifier quay về khu xác minh sau đăng nhập và giữ đường dẫn nghiệp vụ', () => {
  for (const path of ['/', '/projects/new', '/help', '/admin', 'https://example.test']) {
    assert.equal(postLoginPath('verifier', path), '/verify', path)
  }
  assert.equal(postLoginPath('verifier', '/me'), '/verify/my-work')
  assert.equal(postLoginPath('verifier', '/verify/change-requests'), '/verify/change-requests')
  assert.equal(postLoginPath('verifier', '/projects/p1?view=verification&from=my-work'), '/projects/p1?view=verification&from=my-work')
  assert.equal(postLoginPath('verifier', '/change-password'), '/change-password')
  assert.equal(postLoginPath('user', '/help'), '/help')
  assert.equal(postLoginPath('admin', '/verify'), '/admin')
})
