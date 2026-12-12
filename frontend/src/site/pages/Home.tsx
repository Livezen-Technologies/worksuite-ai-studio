import { ProductHero } from '@worksuite/shell';
import { useAuth } from '../../lib/auth';
import { SitePage } from '../chrome';
import { PRODUCT_ID, account } from '../shell';
import { ApiGraphic, AppPreview, DatasetsGraphic, GatesGraphic, NetworkGraphic, SpeechGraphic, TrainingCard } from '../mocks';
import latest from 'virtual:latest-release';
import { releaseSlug } from '../slug';
import { AnimatedNumber, BentoCard, Container, Heading, Link, Subheading } from '../ui';

/** The trilingual greeting and the three workloads, from the landing's own copy: the hero's picture. */
function HeroPicture() {
  return (
    <div className="flex size-full flex-col justify-center gap-6 rounded-3xl bg-site-surface p-8 ring-1 ring-site-hairline sm:p-12">
      <div className="flex flex-col gap-2 text-4xl font-medium tracking-tight sm:text-5xl">
        <span lang="si" className="text-site-fg">ආයුබෝවන්</span>
        <span className="text-site-fg-muted">ayubowan</span>
        <span className="text-site-fg-muted">welcome</span>
      </div>
      <ul className="flex flex-wrap gap-2 text-sm font-medium">
        {['Chat', 'Speech to text', 'Training'].map((t) => (
          <li key={t} className="rounded-full bg-site-primary-soft px-3 py-1 text-site-primary-soft-fg">{t}</li>
        ))}
      </ul>
    </div>
  );
}

function Hero() {
  const { user } = useAuth();
  const post = latest && { ...latest, slug: releaseSlug(latest.version, latest.title) };
  return (
    <ProductHero
      product={PRODUCT_ID}
      logo
      title="Sinhala AI, on your servers."
      lead="AI Studio runs chat, speech and training for Sinhala, Singlish and English — on your own GPU and CPU nodes, with your data never leaving them."
      actions={user
        ? [{ preset: 'custom', label: 'Open the app', href: '/' }, { preset: 'custom', label: 'See plans', href: '/pricing' }]
        : [{ preset: 'get-started', href: account.createAccount }, { preset: 'demo', href: account.demo }]}
      note={post ? <Link href={`/blog/${post.slug}`} className="underline underline-offset-2">New in {post.version}: {post.title}</Link> : undefined}
      media={<HeroPicture />}
      mediaLabel="Ayubowan written in Sinhala, Singlish and English, with Chat, Speech to text and Training"
    />
  );
}

function Stats() {
  const stats: [number, number, string, string][] = [
    [14.1, 1, 'M', 'rows of curated Sinhala training data'],
    [1.07, 2, 'M', 'Sinhala speech recordings for ASR'],
    [14, 0, '', 'model packages in the Engine registry'],
    [21, 0, '', 'models ready to chat with'],
  ];
  return (
    <Container className="mt-16">
      <dl className="grid grid-cols-2 gap-x-8 gap-y-10 lg:grid-cols-4">
        {stats.map(([n, d, suffix, label]) => (
          <div key={label} className="border-s border-site-border ps-6">
            <dd className="text-4xl font-medium tracking-tight text-site-fg"><AnimatedNumber start={0} end={n} decimals={d} />{suffix}</dd>
            <dt className="mt-2 text-sm/6 text-site-fg-muted">{label}</dt>
          </div>
        ))}
      </dl>
    </Container>
  );
}

function FeatureSection() {
  return (
    <div className="overflow-hidden">
      <Container className="pb-24">
        <Heading as="h2" className="max-w-3xl">One control plane for chat, speech and training.</Heading>
        <div className="mt-16"><AppPreview /></div>
      </Container>
    </div>
  );
}

function BentoSection() {
  return (
    <Container>
      <Subheading>Build</Subheading>
      <Heading as="h3" className="mt-2 max-w-3xl">From your data to your own model.</Heading>
      <div className="mt-10 grid grid-cols-1 gap-4 sm:mt-16 lg:grid-cols-6 lg:grid-rows-2">
        <BentoCard
          eyebrow="Speech"
          title="Transcribe Sinhala live"
          description="Speak or upload audio and video: the transcript appears as you talk, numbers become digits, and captions export as SRT or VTT. Mixed Sinhala and English is handled phrase by phrase."
          graphic={<SpeechGraphic />}
          className="max-lg:rounded-t-4xl lg:col-span-3 lg:rounded-tl-4xl"
        />
        <BentoCard
          eyebrow="Custom LLM"
          title="Train a model that is yours"
          description="Pick a base model and a dataset. A GPU node fine-tunes it, the Studio builds it and it appears in Chat under your name — no notebooks, no copying weights by hand."
          graphic={<div className="absolute inset-x-10 top-10"><TrainingCard /></div>}
          fade={['bottom']}
          className="lg:col-span-3 lg:rounded-tr-4xl"
        />
        <BentoCard
          eyebrow="Data"
          title="Datasets with their rights"
          description="Every dataset carries its source, licence and approval. Clean, de-duplicate, categorise and freeze them into balanced training mixes."
          graphic={<DatasetsGraphic />}
          className="lg:col-span-2 lg:rounded-bl-4xl"
        />
        <BentoCard
          eyebrow="Gateway"
          title="Your own AI API"
          description="Keys with scopes, quotas and IP limits. Chat, generate, embed — and download models and datasets — from your own apps."
          graphic={<ApiGraphic />}
          className="lg:col-span-2"
        />
        <BentoCard
          eyebrow="Languages"
          title="Sinhala, Singlish, English"
          description="Chat models tuned for Sinhala understand Singlish typed in Latin letters and answer in clear Sinhala."
          graphic={
            <div className="absolute inset-0 flex flex-col justify-center gap-3 px-10 text-2xl font-medium tracking-tight text-site-fg">
              <span>ආයුබෝවන්</span><span className="text-site-fg-muted">ayubowan</span><span className="text-site-fg-subtle">welcome</span>
            </div>
          }
          className="max-lg:rounded-b-4xl lg:col-span-2 lg:rounded-br-4xl"
        />
      </div>
    </Container>
  );
}

function DarkBentoSection() {
  return (
    <div className="mx-2 mt-2 rounded-4xl bg-gray-900 py-32">
      <Container>
        <Subheading dark>Run</Subheading>
        <Heading as="h3" dark className="mt-2 max-w-3xl">Every machine you have, working together.</Heading>
        <div className="mt-10 grid grid-cols-1 gap-4 sm:mt-16 lg:grid-cols-6 lg:grid-rows-2">
          <BentoCard dark eyebrow="Nodes" title="Add a GPU with one command"
            description="Install the node agent and the machine joins over an encrypted tunnel — nothing is opened to the internet. It takes chat, speech and training jobs on its own."
            graphic={<NetworkGraphic />}
            className="max-lg:rounded-t-4xl lg:col-span-4 lg:rounded-tl-4xl" />
          <BentoCard dark eyebrow="Automation" title="Retrains when data changes"
            description="Pipelines watch their dataset; a change queues a run on the next free node, with retries, live progress and notifications."
            graphic={<div className="absolute inset-x-8 top-8"><TrainingCard dark /></div>}
            fade={['bottom']}
            className="z-10 lg:col-span-2 lg:rounded-tr-4xl" />
          <BentoCard dark eyebrow="Quality" title="Release gates"
            description="A model ships only when it passes measured gates on held-out data — word error, noise, silence, numbers — with two people approving."
            graphic={<GatesGraphic />}
            className="lg:col-span-2 lg:rounded-bl-4xl" />
          <BentoCard dark eyebrow="Privacy" title="Your data stays yours"
            description="Datasets, recordings and models live on your servers. Locked test splits never leave them, and every API call is logged against its key."
            graphic={
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="flex size-28 items-center justify-center rounded-3xl bg-white/5 ring-1 ring-white/15">
                  <svg viewBox="0 0 24 24" className="size-12 text-[#ee87cb]" fill="none" stroke="currentColor" strokeWidth={1.4} aria-hidden>
                    <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
                  </svg>
                </div>
              </div>
            }
            fade={['top']}
            className="max-lg:rounded-b-4xl lg:col-span-4 lg:rounded-br-4xl" />
        </div>
      </Container>
    </div>
  );
}

export default function Home() {
  return (
    <SitePage title="AI Studio — Sinhala AI on your own servers" hero={<Hero />}>
      <Stats />
      <div className="bg-linear-to-b from-site-bg from-50% to-site-bg-muted py-32">
        <FeatureSection />
        <BentoSection />
      </div>
      <DarkBentoSection />
    </SitePage>
  );
}
