"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Arrow, CheckMark, EvidenceTag } from "../../../components/ui/TracefoldUI";
import { reviewCases } from "../../../lib/tracepilot/fixture";
import type { ReviewResolution } from "../../../lib/tracepilot/domain";
import { AppChrome } from "../AppChrome";
import { useDemoSession } from "../demo/DemoSessionProvider";

const alternativeLabels: Array<{ value: ReviewResolution; label: string }> = [
  { value: "rejected", label: "驳回 AI 判断" },
  { value: "unknown", label: "当前无法判断" },
];

export function ReviewPage() {
  const params = useSearchParams();
  const router = useRouter();
  const { state, resolvedCount, allReviewsResolved, resolveReview, publishSnapshot } = useDemoSession();
  const initialCase = reviewCases.findIndex((item) => item.id === params.get("case"));
  const [activeIndex, setActiveIndex] = useState(initialCase >= 0 ? initialCase : 0);
  const activeCase = reviewCases[activeIndex];
  const activeDecision = state.reviewDecisions[activeCase.id];
  const progress = Math.round((resolvedCount / reviewCases.length) * 100);

  function selectCase(index: number) {
    setActiveIndex(index);
    router.replace(`/projects/factor-factory/review?case=${reviewCases[index].id}`);
  }

  function resolve(resolution: ReviewResolution, label: string) {
    resolveReview(activeCase.id, {
      resolution,
      label,
      confirmation: resolution === activeCase.recommendedResolution ? activeCase.confirmation : `用户选择“${label}”，系统保留原始 AI 判断并将该项作为人工处理记录。`,
    });
  }

  function continueToNext() {
    const nextPending = reviewCases.findIndex((item, index) => index > activeIndex && !state.reviewDecisions[item.id]);
    const anyPending = reviewCases.findIndex((item) => !state.reviewDecisions[item.id]);
    const next = nextPending >= 0 ? nextPending : anyPending;
    if (next >= 0) selectCase(next);
  }

  function publish() {
    if (!allReviewsResolved) return;
    publishSnapshot();
    router.push("/projects/factor-factory?view=overview&node=correlation");
  }

  return (
    <AppChrome compact>
      <main className="review-page">
        <header className="review-header">
          <div>
            <span className="page-kicker">第 3 步 · 只确认高影响判断</span>
            <h1>一次确认一个判断</h1>
            <p>当前第 {activeIndex + 1} 条，共 {reviewCases.length} 条。先看推荐结论，需要时再展开证据。</p>
          </div>
          <div className="review-progress-card">
            <div className="review-progress-number"><strong>{resolvedCount}</strong><span>/ {reviewCases.length} 已处理</span></div>
            <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
          </div>
        </header>

        <div className="review-layout review-layout--focused">
          <aside className="review-queue" aria-label="待审核判断">
            <div className="review-queue-title"><span>审核队列</span><b>{reviewCases.length - resolvedCount} 待处理</b></div>
            {reviewCases.map((reviewCase, index) => {
              const decision = state.reviewDecisions[reviewCase.id];
              return (
                <button key={reviewCase.id} className={`review-queue-item ${index === activeIndex ? "is-active" : ""}`} type="button" onClick={() => selectCase(index)}>
                  <span className="queue-index">0{index + 1}</span>
                  <div><small>{reviewCase.category} · 高影响</small><b>{reviewCase.title}</b><span>{reviewCase.impact}</span></div>
                  <CheckMark checked={Boolean(decision)} />
                </button>
              );
            })}
          </aside>

          <section className="review-main" aria-labelledby="review-case-title">
            <div className="review-case-heading">
              <div><span className="case-id">RVW-00{activeIndex + 1}</span><span className="impact-badge">高影响</span><h2 id="review-case-title">{activeCase.title}</h2><p>{activeCase.impact}</p></div>
            </div>

            <div className="judgement-compare">
              <article className="judgement-card judgement-card--ai">
                <div className="judgement-label"><span className="actor-dot actor-dot--ai">AI</span><b>AI 草稿判断</b><span>尚未发布</span></div>
                <blockquote>{activeCase.draft}</blockquote>
              </article>
              <article className="judgement-card judgement-card--recommended">
                <div className="judgement-label"><span className="actor-dot actor-dot--system">✓</span><b>基于证据的推荐结论</b><span>等待你确认</span></div>
                <blockquote>{activeCase.recommendation}</blockquote>
              </article>
            </div>

            <details className="evidence-details">
              <summary><span><b>查看判断依据</b><small>{activeCase.evidence.length} 个证据单元 + 1 条 AI 推断</small></span></summary>
              <div className="evidence-stack">
                <div className="section-heading section-heading--compact"><div><h3>证据链</h3><p>每条结论都能回到具体来源和证据类型。</p></div><span>{activeCase.evidence.length} 个证据单元</span></div>
                {activeCase.evidence.map((evidence) => (
                  <article className="evidence-row" key={evidence.id}>
                    <EvidenceTag kind={evidence.kind} />
                    <p>{evidence.statement}</p>
                    <span>{evidence.source}</span>
                  </article>
                ))}
                <article className="inference-row"><EvidenceTag kind="ai_inference" /><p>{activeCase.inference}</p></article>
              </div>
            </details>

            <section className="resolution-panel">
              <div><span className="eyebrow">推荐动作</span><h3>确认项目采用这条结论</h3></div>
              <button
                className={`button ${activeDecision ? "button--secondary" : "button--primary"} resolution-recommended ${activeDecision?.resolution === activeCase.recommendedResolution ? "is-selected" : ""}`}
                type="button"
                onClick={() => resolve(activeCase.recommendedResolution, activeCase.recommendedLabel)}
              >
                <CheckMark checked={activeDecision?.resolution === activeCase.recommendedResolution} />
                <span><b>{activeCase.recommendedLabel}</b><small>{activeCase.confirmation}</small></span>
              </button>
              <details className="resolution-alternatives">
                <summary>其他处理方式</summary>
                <div className="resolution-options resolution-options--alternatives">
                  {alternativeLabels.map((option) => <button key={option.value} className={activeDecision?.resolution === option.value ? "is-selected" : ""} type="button" onClick={() => resolve(option.value, option.label)}><CheckMark checked={activeDecision?.resolution === option.value} /><span><b>{option.label}</b><small>保留证据与原始 AI 判断，不把不确定性改写成事实。</small></span></button>)}
                </div>
              </details>
            </section>
          </section>
        </div>

        <footer className="review-footer">
          <div><strong>{resolvedCount}/{reviewCases.length} 已处理</strong><span>{allReviewsResolved ? "所有关键判断已确认，可以发布项目快照" : activeDecision ? "当前判断已记录，继续下一条" : "先确认当前判断"}</span></div>
          <div>
            {activeDecision && !allReviewsResolved && <button className="button button--primary" type="button" onClick={continueToNext}>继续下一条 <Arrow /></button>}
            {allReviewsResolved && <button className="button button--primary" type="button" onClick={publish}>发布项目快照 <Arrow /></button>}
          </div>
        </footer>
      </main>
    </AppChrome>
  );
}
