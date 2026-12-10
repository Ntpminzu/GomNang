import Image from 'next/image'
import {
  ArrowDown, ArrowDownRight, ArrowRight, ArrowUp, ChevronDown, CircleHelp,
  ClipboardList, Flag, HandHeart, MessageCircle, ReceiptText, Search, UserRound, Wallet,
} from 'lucide-react'
import { HELP_FAQ_GROUPS, HELP_TOPICS } from '@gomnang/domain/chat-knowledge.ts'
import styles from './help.module.css'

type TopicAnchor = (typeof HELP_TOPICS)[number]['articles'][0]['anchor']

const topicIcons = {
  'find-projects': Search,
  'money-contributions': Wallet,
  contribute: HandHeart,
  'create-project': ClipboardList,
  'my-account': UserRound,
  'project-ledger': ReceiptText,
  'report-project': Flag,
  'gomnang-assistant': MessageCircle,
} satisfies Record<TopicAnchor, typeof Search>

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary'
const sectionLink = `inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-primary underline-offset-4 hover:underline ${focusRing}`

export default function HelpPage() {
  return (
    <div className="space-y-14 sm:space-y-18 lg:space-y-20">
      <nav id="help-topics" aria-label="Chủ đề hướng dẫn" className="scroll-mt-24">
        <div className={`${styles.hero} grid overflow-hidden rounded-3xl lg:min-h-88 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]`}>
          <header className="px-6 pt-8 pb-7 sm:px-10 sm:py-10 lg:px-12 lg:py-12">
            <h1 className="max-w-xl font-display text-[clamp(2.4rem,7vw,4.5rem)] leading-[1.02] font-semibold tracking-tight">
              Hướng dẫn <span className="block font-medium italic">Gom Nắng</span>
            </h1>
            <p className="mt-4 max-w-[34ch] text-pretty leading-relaxed sm:mt-5 sm:text-lg">
              Tìm dự án, theo dõi đóng góp và quản lý dự án của bạn.
            </p>
            <a href="#faq" className={`${styles.faqButton} mt-5 inline-flex min-h-12 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold sm:mt-6`}>
              <CircleHelp aria-hidden="true" className="size-4.5 shrink-0" />
              Câu hỏi thường gặp
              <ArrowDown aria-hidden="true" className="ml-1 size-4 shrink-0" />
            </a>
          </header>
          <div className="relative min-h-34 sm:min-h-52 lg:min-h-full">
            <Image
              alt=""
              src="/images/help-community.webp"
              fill
              loading="eager"
              sizes="(min-width: 1152px) 584px, (min-width: 1024px) 52vw, calc(100vw - 2rem)"
              className="object-cover object-[center_15%] sm:object-[center_38%] lg:object-[center_48%]"
            />
          </div>
        </div>

        <h2 className="mt-7 mb-3 font-display text-2xl font-semibold tracking-tight sm:mt-10 sm:mb-5 sm:text-3xl">Chọn chủ đề</h2>
        <ul className="grid gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4" role="list">
          {HELP_TOPICS.map(({ title, description, articles }) => {
            const anchor = articles[0].anchor
            const Icon = topicIcons[anchor]
            return (
              <li key={anchor}>
                <a href={`#${anchor}`} className={`relative flex h-full items-start gap-3 rounded-2xl border bg-card py-3.5 pr-10 pl-3.5 hover:border-primary/45 hover:bg-primary/5 sm:flex-col sm:p-4.5 ${focusRing}`}>
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary sm:size-10">
                    <Icon aria-hidden="true" className="size-4.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block leading-snug font-semibold text-card-foreground">{title}</span>
                    <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{description}</span>
                  </span>
                  <ArrowDownRight aria-hidden="true" className="absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-primary sm:top-6 sm:right-4.5 sm:translate-y-0" />
                </a>
              </li>
            )
          })}
        </ul>
      </nav>

      <section id="faq" tabIndex={-1} aria-labelledby="faq-title" className="scroll-mt-22 border-t pt-7 sm:pt-10 lg:grid lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] lg:gap-10">
        <div className="mb-5 lg:sticky lg:top-24 lg:mb-0 lg:self-start">
          <h2 id="faq-title" className="font-display text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">Câu hỏi thường gặp</h2>
          <nav aria-label="Nhóm câu hỏi" className="mt-5 hidden border-l pl-4 lg:block">
            {HELP_FAQ_GROUPS.map(({ title, questions }) => (
              <a key={title} href={`#group-${questions[0].anchor}`} className={`flex min-h-11 items-center rounded-md py-2 pr-2 text-sm font-medium text-muted-foreground hover:text-primary ${focusRing}`}>
                {title}
              </a>
            ))}
          </nav>
        </div>
        <div className="min-w-0 space-y-5 sm:space-y-6">
          {HELP_FAQ_GROUPS.map(({ title, questions }) => (
            <div key={title} id={`group-${questions[0].anchor}`} tabIndex={-1} className="scroll-mt-24 overflow-hidden rounded-2xl border bg-card">
              <h3 className="border-b bg-secondary/70 px-4 py-3 text-sm font-semibold sm:px-5">{title}</h3>
              <ul className="divide-y" role="list">
                {questions.map(({ anchor, question, answer, articleAnchor }) => (
                  <li key={anchor}>
                    <details className="group open:bg-primary/5">
                      <summary className="flex min-h-13 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-[0.9375rem] leading-snug font-semibold hover:bg-primary/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:px-5 sm:text-base [&::-webkit-details-marker]:hidden">
                        {question}
                        <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-primary group-open:rotate-180" />
                      </summary>
                      <div id={anchor} tabIndex={-1} className="scroll-mt-32 px-4 pb-3 sm:px-5">
                        <p className="max-w-[68ch] leading-relaxed text-muted-foreground">{answer}</p>
                        <a href={`#${articleAnchor}`} className={sectionLink}>
                          Xem hướng dẫn liên quan <ArrowRight aria-hidden="true" className="size-4" />
                        </a>
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <a href="#help-topics" className={sectionLink}>
            <ArrowUp aria-hidden="true" className="size-4" /> Về danh sách chủ đề
          </a>
        </div>
      </section>

      <section aria-labelledby="guides-title" className="border-t pt-7 sm:pt-10 lg:grid lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] lg:gap-10">
        <div className="mb-5 lg:sticky lg:top-24 lg:mb-0 lg:self-start">
          <h2 id="guides-title" className="font-display text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">Hướng dẫn từng bước</h2>
          <a href="#help-topics" className={`${sectionLink} mt-3 hidden lg:inline-flex`}>
            <ArrowUp aria-hidden="true" className="size-4" /> Về danh sách chủ đề
          </a>
        </div>
        <div className="min-w-0 space-y-5">
          {HELP_TOPICS.map(({ title, articles }) => {
            const Icon = topicIcons[articles[0].anchor]
            return (
              <div key={title} className="divide-y rounded-2xl border bg-card">
                {articles.map(({ anchor, title, summary, steps }) => (
                  <article key={anchor} id={anchor} tabIndex={-1} aria-labelledby={`${anchor}-title`} className="scroll-mt-24 rounded-2xl p-4 sm:p-6 lg:p-7">
                    <div className="flex items-start gap-3">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <Icon aria-hidden="true" className="size-5" />
                      </span>
                      <h3 id={`${anchor}-title`} className="self-center text-xl leading-snug font-semibold tracking-tight sm:text-2xl">{title}</h3>
                    </div>
                    <p className="mt-4 max-w-[68ch] leading-relaxed text-muted-foreground">{summary}</p>
                    <ol className="mt-4 max-w-[68ch] space-y-3" role="list">
                      {steps.map((step, index) => (
                        <li key={step} className="flex items-start gap-3 leading-relaxed">
                          <span aria-hidden="true" className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-foreground">{index + 1}</span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  </article>
                ))}
                <div className="px-4 sm:px-6 lg:hidden">
                  <a href="#help-topics" className={sectionLink}>
                    <ArrowUp aria-hidden="true" className="size-4" /> Về danh sách chủ đề
                  </a>
                </div>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
