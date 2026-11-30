# Mandarin Grammar Structure & Segmentation Accuracy Upgrade

This plan verifies and upgrades the application's client-side Chinese word segmentation and deterministic syntactic structure analyzer so every sentence's compound boundaries, constituent sequence (`S + T + P + Adv + V + C + O`), and token-level grammar labels reflect genuine Mandarin linguistics without extra AI calls. It also adds a repeatable automated test suite covering core Mandarin sentence patterns and compound edge cases.

### User Review & Critical Decisions

> [!IMPORTANT] All key scope and behavior choices from Phase 1 clarification are locked in below. Review the architecture and test coverage before approving execution.

-   **Confirmed Decision 1 (Scope)**: Improve **both** Chinese word/compound segmentation and syntactic grammar role definitions (`S`, `T`, `P`, `Adv`, `V`, `C`, `O`, `Part`).
-   **Confirmed Decision 2 (Local Rules Only)**: Keep syntactic structure fixes strictly inside deterministic local client rules and built-in lexical data, without adding new AI calls or background LLM rewrites.
-   **Confirmed Decision 3 (Automated Verification)**: Add an automated verification test suite validating Mandarin word order, grammar roles, and compound segmentation cases.

### 1. Overview & Core Concept

-   **What It Does**: Replaces fragile raw-character string slicing with a token-aware, clause-aware Mandarin parser paired with context-preserving word segmentation, ensuring both multi-character word boundaries and grammar labels are consistent across the entire reading and practice experience.
-   **Target Audience / Persona**: Mandarin learners relying on Main Reader compound grouping, Sentence Syntax Structure breakdowns, Constituent Complexity sorting, and Practice Mode word-order assembly slots.
-   **Key Value**: Eliminates mis-grouped reduplications/complements, dropped trailing modal particles behind punctuation, bogus 2-character verb slicing on non-pronoun subjects, and token-to-role mismatches while keeping parse latency instant (`< 5 ms`).

### 2. User Experience & Visual Design

-   **Key User Flows**:
    1.  **Main Reader & Word Hover**: Sentences display clean compound boundaries (`今天`, `图书馆`, `看书`, `站起来`, `高兴极了` / `高高兴兴`, `买得起`) while respecting user-enabled custom compounds and explicitly disabled compounds.
    2.  **Sentence Syntax Structure Breakdown**: Opening the Syntax Inspector on any sentence immediately renders accurate role pills (`Subject (S)`, `Time (T)`, `Place (P)`, `Adverbial (Adv)`, `Verb (V)`, `Complement (C)`, `Object (O)`, `Particle (Part)`) across single and multi-clause sentences, preserving punctuation cleanly and matching constituent formula badges.
    3.  **Practice Mode Assembly Slots**: Full-Set word assembly tiles display role hints (`S`, `T`, `P`, `Adv`, `V`, `C`, `O`, `Part`) derived from non-overlapping character span alignment rather than loose substring checks, preventing repeated particles like `的`, `了`, or `在` from inheriting the wrong phrase role.
-   **Visual Identity & Theme**: Preserves the existing editorial reading UI, tone-colored Hanzi/Pinyin typography, pastel constituent color-coding tokens, and compact card geometry with zero visual regressions.
-   **Interactive Feedback**: Previously saved broken local heuristic parses in browser storage automatically refresh cleanly on read, while preserving any cached user-triggered AI deep analyses untouched.

### 3. Key Product Decisions & Trade-Offs

-   **Decision 1: Whole-Sentence Statistical Context Before Fallback Tokenization**
    -   *Chosen Approach*: Compute browser `Intl.Segmenter` word spans once across the full sentence string, then align fallback boundaries against custom enabled compounds, disabled compound character-split spans, dictionary Trie matches, and refined morphological patterns.
    -   *Why*: Running the statistical segmenter on truncated right-hand substrings destroys left-hand context and causes compounding mistakes at word boundaries.
    -   *Alternatives Considered*: Relying exclusively on greedy longest-match Trie lookup, which misses natural compounds outside the static dictionary and mishandles ambiguous sequences like `十分` or multi-character verbs with complements.

-   **Decision 2: Token-Driven Multi-Clause Deterministic Syntax Parser**
    -   *Chosen Approach*: Feed `segmentMandarinText` word tokens into the syntactic analyzer, strip and restore trailing sentence punctuation safely, detect clause boundaries across Chinese/English commas and conjunction pairs, and classify Mandarin constructions using lexical sets plus syntactic position rules.
    -   *Why*: Slicing raw characters (`slice(0, 2)`) splits two-syllable nouns/subjects in half and fails whenever punctuation (`？`, `。`, `！`) sits after particles like `吗` or `了`. Operating over segmented words lets the parser identify modified noun phrases (`[Possessive/Adj] + 的 + Noun`, `[Dem/Num + Measure] + Noun`), time expressions (`[Num]点/年/月/日/天/星期...`), locative frames (`在/从/到/向/往 + Place`), coverb/prepositional adjuncts (`把/被/给/跟/和/对/比 + NP`), copula (`是`) and existential (`有`) predicates, adjectival predicates (`很/非常/真/太 + Adj`), verbal complements (`V + 得/不 + C`, `V + 完/好/到/懂/见/清楚`, directional complements), and A-not-A / modal questions.
    -   *Alternatives Considered*: Calling an external LLM on every sentence render, which conflicts with the local-rules requirement and introduces latency/network failure points.

-   **Decision 3: Versioned Heuristic Cache Entries Preserving Existing AI Analyses**
    -   *Chosen Approach*: Tag local heuristic parses with a rule-engine version marker so outdated v1 heuristic snapshots regenerate automatically upon lookup, while leaving genuinely fetched AI deep-analysis records intact in local storage.
    -   *Why*: Without cache invalidation for old heuristic records, users would continue seeing mis-labeled constituents cached prior to the parser upgrade.
    -   *Alternatives Considered*: Wiping the entire syntax cache key namespace, which would unnecessarily discard saved AI linguistic analyses.

-   **Decision 4: Unified Non-Overlapping Character-Span Role Alignment**
    -   *Chosen Approach*: Align syntactic segments to tokenized words using strict forward character offsets first and exact boundary/lexical rules second, replacing loose `.includes()` matching in modal pill generation.
    -   *Why*: Prevents common single-character tokens (`了`, `的`, `在`, `是`, `不`) from matching inside unrelated multi-character constituents elsewhere in the sentence.
    -   *Alternatives Considered*: Re-parsing tokens independently in each modal, which caused formula badges and token pills to drift out of sync.

### 4. Technical Architecture & Data Strategy *(Technical Reference)*

-   **Architecture & Data Flow**:

```
┌─────────────────────────────────────────────────────────────────────────┐
│                          Raw Sentence Input                             │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                 Segmentation Pipeline (Token Producer)                  │
│  • Whole-sentence Intl.Segmenter context map                            │
│  • Highest-priority Custom Enabled Compounds & Disabled Split Spans     │
│  • Trie Longest Match & Refined Morphology (AABB/ABAB, A-not-A,         │
│    Measure Phrases, Extended Verb Complements, Role/Title Compounds)    │
└───────────────┬───────────────────────────────────────┬─────────────────┘
                │ WordItem[] (exact start/end offsets)  │
                ▼                                       ▼
┌───────────────────────────────┐     ┌───────────────────────────────────┐
│ Deterministic Clause & Syntax │     │   Unified Role-Span Aligner       │
│ Parser (Local Rules Only)     │────▶│  • Forward non-overlapping spans  │
│  • Punctuation-safe particles │     │  • Shared lexical refinements     │
│  • S / T / P / Adv / V / C / O│     │  • Feeds Syntax Breakdown Pills   │
│  • Copula, Existential, Adj,  │     │    & Practice Mode Assembly Slots │
│    Coverbs (把/被/给/比/对),  │     └─────────────────┬─────────────────┘
│    & Multi-clause handling    │                       │
└───────────────┬───────────────┘                       │
                │ Rule version stamp                    ▼
                ▼                         ┌───────────────────────────────┐
┌───────────────────────────────┐         │  Automated Verification Suite │
│ Syntax Cache (Memory + Local) │         │  • 25+ Segmentation & Grammar │
│  • Auto-refreshes stale rule  │         │    pattern assertions (tsx)   │
│    parses on lookup           │         └───────────────────────────────┘
│  • Preserves cached AI parses │
└───────────────────────────────┘
```

-   **Data Model & State**:
    -   `SentenceSyntaxAnalysis` gains an optional internal rule-engine metadata marker distinguishing upgraded local heuristic parses from stale pre-upgrade heuristic entries and AI-generated records, while preserving full backward schema compatibility (`segments`, `constituents`, `structurePattern`, `grammarNotes`).
    -   `WordItem` continues emitting exact `startIndex` and `endIndex` offsets so every character in the original sentence maps losslessly without overlap or gaps.
-   **Interactive Component & State Mapping**:
    -   **Main Reader & Dictionary Overrides**: Custom compound enable/disable toggles rebuild trie/boundary state and reflect cleanly through `segmentMandarinText`.
    -   **Sentence Syntax Inspector**: Reads cached or instantly computed `SentenceSyntaxAnalysis`, splits tokens consistently via unified forward span alignment, and renders punctuation tokens cleanly alongside constituent badges (`S + T + P + V + O`, etc.).
    -   **Practice Mode Assembly**: Uses `mapWordTokensToSyntaxRoles` backed by the upgraded analyzer and unified span alignment so word-assembly slot badges match the syntax breakdown exactly.
-   **Automated Verification Strategy**:
    -   Create a standalone deterministic TypeScript test suite runnable via the existing runtime runner and wired into a test script, verifying:
        1.  **Segmentation cases**: custom enabled vs disabled compound boundaries, whole-sentence `Intl.Segmenter` context accuracy, A-not-A forms, reduplications without false positives, quantifier/time phrases, and directional/potential complements (`V得C` / `V不C` / `整理起来`).
        2.  **Grammar structure cases**: simple `S + V + O`, `S + T + P + V + O`, sentence-initial `T + S + V + O`, copula `是`, existential `在[P]有[O]`, adjectival predicates `天气很冷。`, punctuation-followed modal particles (`今天天气很好吗？`, `我吃饭了。`), coverb constructions (`把`, `被`, `给`, `跟...一起`), verbal complements (`跑得很快`, `听得懂`, `写完了`), modified noun phrase subjects (`我的朋友`, `这本书`), and multi-clause sentences (`因为下雨，所以我不去。`, `回家以后，我喝茶。`).
