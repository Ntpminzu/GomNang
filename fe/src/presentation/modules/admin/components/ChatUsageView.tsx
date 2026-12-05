import { CHAT_STAGES, type AiUsage } from '@gomnang/domain/ai-usage.ts'
import { EmptyState, StatTile, type Tone } from '@/presentation/components/index.ts'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/presentation/components/ui/table.tsx'
import { chatStageLabel, dateTime, number, seconds } from './usage-format.ts'
import { ListPanel, ListRow, MethodNote, StatusBadge, TableFrame } from './UsageParts.tsx'
import { ChatRequestDetailDialog } from './ChatRequestDetailDialog.tsx'

const STATUS: Record<string, { label: string; tone: Tone }> = {
  answered: { label: 'Đã trả lời', tone: 'success' },
  refused: { label: 'Từ chối', tone: 'warning' },
  clarification: { label: 'Cần làm rõ', tone: 'warning' },
  failed: { label: 'Lỗi', tone: 'danger' },
}
const Status = ({ status }: { status: string }) => <StatusBadge {...(STATUS[status] ?? { label: status, tone: 'neutral' })} />
const avg = (value: number | null) => number(value === null ? null : Math.round(value))

/** Tab "Trợ lý hỏi đáp": số liệu chat_requests (US-9 của An), cùng bố cục với tab người gác cổng, giữ đủ mọi số đo và mẫu số. */
export function ChatUsageView({ data }: { data: AiUsage }) {
  const { totals, latency, tokens } = data
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Request đã ghi nhận" value={number(totals.requests)} hint="Gồm trả lời, từ chối và lỗi" />
        <StatTile label="Đã trả lời" value={number(totals.answered)} hint={`Từ chối ${number(totals.refused)} · làm rõ ${number(totals.clarification)} · lỗi ${number(totals.failed)}`} />
        <StatTile label="Thời gian trung bình" value={seconds(latency.avgMs)} hint={`Tổng latency / ${latency.denominator} request, gồm mọi trạng thái`} />
        <StatTile label="Token generation mỗi lượt" value={avg(tokens.avgTotalPerMeasuredRequest)}
          hint={`Tổng ${number(tokens.total)} · có số đo ${tokens.totalDenominator}/${totals.requests} request`} />
      </div>

      <ListPanel id="input-guard-usage" title="Kiểm tra đầu vào">
        <ListRow label="Có metadata guard / bản ghi cũ" value={`${data.guard.trackedRequests} / ${data.guard.legacyRequests}`} />
        <ListRow label="Lần thử classifier / Judge" value={`${data.guard.classifierCalls} / ${data.guard.judgeCalls}`} />
        <ListRow label="Judge ALLOW / BLOCK / CLARIFY" value={`${data.guard.decisions.allow} / ${data.guard.decisions.block} / ${data.guard.decisions.clarify}`} />
        <ListRow label="Classifier INJECTION nhưng Judge ALLOW" value={number(data.guard.disagreements)} />
        <ListRow label="Lỗi precheck / classifier / Judge" value={`${data.guard.stageFailures.precheck} / ${data.guard.stageFailures.classifier} / ${data.guard.stageFailures.judge}`} />
        <ListRow label="Token Judge input / output / tổng" value={`${number(data.guard.judgeTokens.input)} / ${number(data.guard.judgeTokens.output)} / ${number(data.guard.judgeTokens.total)} · ${data.guard.judgeTokens.denominator} lượt có đủ số đo`} />
        {(['queue', 'precheck', 'classifier', 'judge', 'total'] as const).map(stage => {
          const value = data.guard.latency[stage]
          return <ListRow key={stage} label={`Guard ${stage}: TB / p50 / p95`} value={`${seconds(value.meanMs)} / ${seconds(value.p50Ms)} / ${seconds(value.p95Ms)} · n=${value.denominator}`} />
        })}
      </ListPanel>

      <TableFrame id="chat-stage-latency" title="Thời gian từng tầng"
        note="Phân vị tính trên các lượt có số đo trong khoảng đã chọn.">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Tầng</TableHead><TableHead className="text-right">Số mẫu</TableHead>
            <TableHead className="text-right">P50</TableHead><TableHead className="text-right">P95</TableHead>
          </TableRow></TableHeader>
          <TableBody>{CHAT_STAGES.map(stage => {
            const timing = data.chatStageLatency[stage]
            return <TableRow key={stage}>
              <TableCell>{chatStageLabel[stage]}</TableCell>
              <TableCell className="text-right tabular-nums">{number(timing.sampleCount)}</TableCell>
              <TableCell className="text-right tabular-nums">{seconds(timing.p50Ms)}</TableCell>
              <TableCell className="text-right tabular-nums">{seconds(timing.p95Ms)}</TableCell>
            </TableRow>
          })}</TableBody>
        </Table>
      </TableFrame>

      {totals.requests === 0 && <EmptyState title="Chưa có request trong khoảng đã chọn" />}
      {totals.requests > 0 && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <ListPanel id="chat-calls" title="Nguồn xử lý và lần gọi">
              <ListRow label="Model trả lời (gồm lần gọi thất bại)" value={`${number(totals.modelOrigin)} request`} />
              <ListRow label="Quy tắc trả lời" value={`${number(totals.ruleOrigin)} request`} />
              <ListRow label="Chưa xác định nguồn" value={`${number(totals.unknownOrigin)} request`} />
              <ListRow label="Lần thử gọi model" value={number(totals.llmCalls)} />
              <ListRow label="Lần gọi embedding" value={number(totals.embeddingCalls)} />
              <ListRow label="Embedding tokens đã đo được"
                value={`${number(tokens.embedding)} · ${tokens.embeddingDenominator}/${totals.requests} request · TB ${avg(tokens.avgEmbeddingPerMeasuredRequest)}`} />
            </ListPanel>
            <ListPanel id="usage-reasons" title="Lỗi và lý do xử lý">
              {data.byReason.map((row) => (
                <ListRow key={`${row.status}:${row.reasonCode}:${row.httpStatus}`} value={`${number(row.count)} request`}
                  label={<><Status status={row.status} /><code className="break-all text-xs">{row.reasonCode} · HTTP {row.httpStatus}</code></>} />
              ))}
            </ListPanel>
          </div>

          <TableFrame id="usage-recent" title="Request gần nhất (tối đa 50)" note="Chọn mã lượt để xem lời đáp và thời gian xử lý.">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Thời điểm</TableHead>
                  <TableHead>Request</TableHead>
                  <TableHead>Câu hỏi người dùng</TableHead>
                  <TableHead>Kết cục</TableHead>
                  <TableHead>Lý do · HTTP</TableHead>
                  <TableHead>Nguồn</TableHead>
                  <TableHead>Guard / quyết định</TableHead>
                  <TableHead>Thời gian classifier / Judge</TableHead>
                  <TableHead className="text-right">Gọi model / embedding</TableHead>
                  <TableHead className="text-right">Tokens input / output / thinking</TableHead>
                  <TableHead className="text-right">Tokens generation / embedding</TableHead>
                  <TableHead className="text-right">Thời gian</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.recent.map((r) => (
                  <TableRow key={r.requestId}>
                    <TableCell className="whitespace-nowrap"><time dateTime={r.startedAt}>{dateTime(r.startedAt)}</time></TableCell>
                    <TableCell className="tabular-nums"><ChatRequestDetailDialog requestId={r.requestId} /></TableCell>
                    <TableCell>
                      <p className="w-48 max-w-[55vw] whitespace-pre-wrap [overflow-wrap:anywhere] sm:w-64">
                        {r.message ?? '—'}
                      </p>
                    </TableCell>
                    <TableCell><Status status={r.status} /></TableCell>
                    <TableCell className="whitespace-nowrap"><code className="text-xs">{r.reasonCode} · HTTP {r.httpStatus}</code></TableCell>
                    <TableCell>{r.origin ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap">{r.guardVersion ? <><span>{r.guardVersion} / {r.guardMetadata?.judge.decision ?? r.guardMetadata?.precheck.outcome ?? '—'}</span><small className="block">{r.correlationId ?? '—'}</small></> : '—'}</TableCell>
                    <TableCell className="whitespace-nowrap">{seconds(r.guardMetadata?.classifier.durationMs ?? null)} / {seconds(r.guardMetadata?.judge.durationMs ?? null)}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.modelCalls} / {r.embeddingCalls}</TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">{number(r.inputTokens)} / {number(r.outputTokens)} / {number(r.thinkingTokens)}</TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">{number(r.totalTokens)} / {number(r.embeddingTokens)}</TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">{seconds(r.latencyMs)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>
        </>
      )}

      <MethodNote label="Cách tính số liệu trợ lý hỏi đáp">
        <p>Chi phí API: không áp dụng (local). Chi phí TB/request: không áp dụng (local). Chưa đo chi phí phần cứng/điện.</p>
        <p>Token trung bình = tổng token đã đo / số request có số đo; generation không gồm embedding. Không có số đo hiện “—”. Số 0 chỉ là số đo thực hoặc tổng của khoảng không có request.</p>
        <p>Latency là thời gian cả request; phản hồi quy tắc và lỗi nhanh cũng được tính. Log có thể thiếu khi tiến trình hoặc DB lỗi. Chỉ tính embedding câu hỏi, không gồm lệnh index tài liệu.</p>
        <p>Pipeline RAG hiện tại không gọi tools LLM.</p>
        <p>Guard tính riêng với generation. Latency từng lớp gồm các lần thất bại có số đo, bỏ lớp chưa chạy và bản ghi cũ. Token Judge chỉ tính các lượt có đủ ba số đo. Bất đồng classifier/Judge không phải độ chính xác.</p>
      </MethodNote>
    </div>
  )
}
