import { HELP_FAQ_GROUPS, HELP_TOPICS } from '@gomnang/domain/chat-knowledge.ts'
import { ArrowDownRight, ChevronDown, CircleHelp } from 'lucide-react'
import { PageHeader, linkClass } from '@/presentation/components/index.ts'

export default function HelpPage() {
  const topicLink = 'flex items-start justify-between gap-3 rounded-2xl border bg-card p-4 hover:border-primary hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:p-5'

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Hướng dẫn Gom Nắng" description="Chọn việc bạn muốn làm hoặc mở câu hỏi thường gặp để xem câu trả lời nhanh." />

      <nav id="help-topics" aria-label="Chủ đề hướng dẫn" className="mb-10 grid scroll-mt-24 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <a href="#faq" className={`${topicLink} border-primary/30 bg-primary/5 sm:col-span-2 lg:col-span-4`}>
          <span className="flex items-start gap-3">
            <CircleHelp aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
            <span>
              <span className="block font-semibold">Câu hỏi thường gặp</span>
              <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">Tra nhanh câu trả lời về đóng góp, dự án và tài khoản.</span>
            </span>
          </span>
          <ArrowDownRight aria-hidden="true" className="mt-1 size-4 shrink-0 text-primary" />
        </a>
        {HELP_TOPICS.map(({ title, description, articles }) => (
          <a key={articles[0].anchor} href={`#${articles[0].anchor}`} className={topicLink}>
            <span>
              <span className="block font-semibold">{title}</span>
              <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{description}</span>
            </span>
            <ArrowDownRight aria-hidden="true" className="mt-1 size-4 shrink-0 text-primary" />
          </a>
        ))}
      </nav>

      <div className="max-w-3xl space-y-8">
        <section id="faq" tabIndex={-1} aria-labelledby="faq-title" className="scroll-mt-24">
          <h2 id="faq-title" className="mb-4 font-heading text-2xl font-semibold">Câu hỏi thường gặp</h2>
          <div className="space-y-5">
            {HELP_FAQ_GROUPS.map(({ title, questions }) => (
              <div key={title}>
                <h3 className="mb-2 text-sm font-semibold text-muted-foreground">{title}</h3>
                <ul className="divide-y rounded-xl border bg-card">
                  {questions.map(({ anchor, question, answer, articleAnchor }) => (
                    <li key={anchor}>
                      <details className="group">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 font-medium hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                          {question}
                          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-primary group-open:rotate-180" />
                        </summary>
                        <div id={anchor} tabIndex={-1} className="scroll-mt-32 space-y-2 px-4 pb-4 text-sm leading-relaxed">
                          <p className="text-muted-foreground">{answer}</p>
                          <a href={`#${articleAnchor}`} className={linkClass}>Xem hướng dẫn liên quan</a>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <a href="#help-topics" className={`${linkClass} mt-4 inline-block text-sm`}>Về danh sách chủ đề</a>
        </section>

        {HELP_TOPICS.map(({ title, articles }) => (
          <section key={title} aria-label={title} className="space-y-5 rounded-2xl border bg-card p-5 sm:p-6">
            {articles.map(({ anchor, title, summary, steps }, index) => (
              <article
                key={anchor}
                id={anchor}
                tabIndex={-1}
                aria-labelledby={`${anchor}-title`}
                className={`scroll-mt-24 space-y-3 rounded-md ${index ? 'border-t pt-5' : ''}`}
              >
                {index === 0
                  ? <h2 id={`${anchor}-title`} className="font-heading text-xl font-semibold">{title}</h2>
                  : <h3 id={`${anchor}-title`} className="font-heading text-lg font-semibold">{title}</h3>}
                <p className="leading-relaxed text-muted-foreground">{summary}</p>
                <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed marker:font-semibold marker:text-primary">
                  {steps.map((step) => <li key={step} className="pl-1">{step}</li>)}
                </ol>
              </article>
            ))}
            <a href="#help-topics" className={`${linkClass} inline-block text-sm`}>Về danh sách chủ đề</a>
          </section>
        ))}
      </div>
    </div>
  )
}
