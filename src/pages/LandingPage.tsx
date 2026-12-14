import { useState } from 'react';
import { Link } from 'react-router-dom';
import { StillPointLogo } from '@/components/ui/StillPointLogo';
import { TechText } from '@/components/reactbits/TechText';
import { MagicRings } from '@/components/reactbits/MagicRings';
import { Button, Card } from '@/components/ui/shared';
import { resolvePublicUrl } from '@/lib/utils';
import {
  Camera,
  CheckCircle2,
  Download,
  ArrowRight,
  ChevronRight,
  Smartphone,
  Shield,
  MapPin,
  Cpu,
  Route,
  Footprints,
  Bus,
  Building2,
  Sparkles,
  Activity,
} from 'lucide-react';

interface LandingPageProps {
  onOpenPwaModal: () => void;
}

export function LandingPage({ onOpenPwaModal }: LandingPageProps) {
  const [activeStage, setActiveStage] = useState(0);

  const stages = [
    {
      title: 'Photo Capture & EXIF GPS',
      shortTitle: 'Photo + EXIF',
      tag: 'Zero Friction',
      description:
        'A citizen snaps an on-site photo. High-precision latitude, longitude, and timestamp are extracted directly from device camera GPS telemetry with geotag watermarking.',
      detail: {
        metric: '12.9716° N, 77.5946° E',
        sub: 'EXIF camera telemetry · Bengaluru',
        code: `{\n  "source": "camera_gps_exif",\n  "lat": 12.9716,\n  "lng": 77.5946,\n  "asset_hint": "MG Road / Vidhana Soudha Corridor"\n}`,
      },
      image: '/images/bengaluru/shivajinagar-bus-station.jpg',
    },
    {
      title: 'AI Vision Triage & Gatekeeper',
      shortTitle: 'Vision AI',
      tag: 'Schema-Enforced',
      description:
        'Multimodal vision models verify public-infrastructure relevance, classify surface degradation, calculate severity (1–4), and prescribe BBMP repair methodology.',
      detail: {
        metric: 'Severity 3 / 4 · High Risk',
        sub: '14-day statutory SLA assigned',
        code: `{\n  "is_public_infrastructure": true,\n  "defect_category": "Pothole",\n  "severity": 3,\n  "confidence": 0.94,\n  "action": "Bituminous cold-mix tack coat compaction"\n}`,
      },
      image: '/images/bengaluru/peenya-metro-barrier-hazard.jpg',
    },
    {
      title: 'Deterministic PostGIS Ward Route',
      shortTitle: 'PostGIS Route',
      tag: '8 BBMP Zones',
      description:
        'The GPS coordinate is resolved against non-overlapping 8-zone BBMP municipal boundary polygons and dispatched to the designated Ward Executive Engineer.',
      detail: {
        metric: 'BBMP East · Indiranagar',
        sub: 'Road Infrastructure Division',
        code: `{\n  "ward_name": "BBMP East Zone",\n  "engineer": "Er. K. Ramesh",\n  "email": "ee.east@bbmp.gov.in",\n  "routing": "ST_Contains(bbmp_polygon, point)"\n}`,
      },
      image: '/images/bengaluru/kr-puram-hanging-bridge.jpg',
    },
    {
      title: 'AI Repair Audit & Closure',
      shortTitle: 'Closed-Loop Audit',
      tag: 'Verified Proof',
      description:
        'Upon repair completion, the site engineer uploads the "After" photo. AI Auditor compares Before vs. After evidence before authorizing ticket closure.',
      detail: {
        metric: 'Resolved · 96% Rigor',
        sub: 'Full surface reinstatement confirmed',
        code: `{\n  "audit_verdict": "Resolved",\n  "confidence": 0.96,\n  "status": "Verified Closed",\n  "remedial_action": "None required"\n}`,
      },
      image: '/images/bengaluru/mg-road-metro-repaired.jpg',
    },
  ];

  const stats = [
    { value: '847+', label: 'Monitored Assets', sub: 'Across Bengaluru corridors', accent: 'text-[#26302A]' },
    { value: '8 Zones', label: 'BBMP Spatial Polygons', sub: 'Non-overlapping PostGIS', accent: 'text-[#C58A66]' },
    { value: '16', label: 'Flagship Landmarks', sub: 'Bus stops & skywalks', accent: 'text-[#5E6F63]' },
    { value: '100%', label: 'Closed-Loop Audits', sub: 'Before & After AI rigor', accent: 'text-[#26302A]' },
  ];

  const assetChips = [
    { icon: Route, label: 'Municipal Roads' },
    { icon: Bus, label: 'BMTC Bus Shelters' },
    { icon: Footprints, label: 'Pedestrian Footpaths' },
    { icon: Building2, label: 'Skywalks & Overbridges' },
  ];

  return (
    <div className="space-y-20 lg:space-y-28 pb-24">
      {/* ==================== HERO WITH MAGIC RINGS + SEPARATED EYE + TECHTEXT ==================== */}
      <section className="relative overflow-hidden border-b border-[#E4E0D6] bg-gradient-to-b from-[#FAF9F5] via-[#F6F4EF] to-[#EDE9E0]/60">
        {/* Interactive WebGL2 MagicRings Background */}
        <div className="absolute inset-0 z-0">
          <MagicRings
            theme="light"
            color="#C58A66"
            colorTwo="#5E6F63"
            ringCount={7}
            motion="pulse"
            speed={0.85}
            lineThickness={1.8}
            glow={0.85}
            baseRadius={0.28}
            radiusStep={0.09}
            expansion={0.08}
            taper={1.35}
            opacity={0.46}
            hoverScale={1.15}
            hoverIntensity={0.85}
            parallax={0.04}
            clickBurst={true}
          />
          {/* Subtle radial readability halo in center */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 50% 45%, rgba(246, 244, 239, 0.86) 0%, rgba(246, 244, 239, 0.45) 48%, rgba(246, 244, 239, 0.15) 100%)',
            }}
          />
        </div>

        {/* Hero Foreground */}
        <div className="relative z-10 max-w-6xl mx-auto px-6 lg:px-8 pt-12 sm:pt-16 pb-20 sm:pb-24 text-center">
          {/* Separated Eye Logo Emblem */}
          <div className="flex flex-col items-center justify-center">
            <div className="inline-flex items-center justify-center p-4 sm:p-5 rounded-3xl bg-white/85 backdrop-blur-md border border-[#E4E0D6] shadow-[0_8px_30px_rgba(38,48,42,0.08)] mb-4 transition-transform duration-300 hover:scale-105">
              <StillPointLogo variant="mark" size={60} />
            </div>

            {/* Interactive TechText Wordmark */}
            <div className="w-full max-w-4xl mx-auto h-24 sm:h-32 md:h-40">
              <TechText
                text="STILL POINT"
                fontFamily="'Plus Jakarta Sans', Inter, sans-serif"
                fontWeight={800}
                fontSize={126}
                letterSpacing={-0.04}
                color="#26302A"
                accentColor="#C58A66"
                reveal="letter"
                dashLength={5}
                dashGap={3}
                strokeWidth={1.6}
                specks={14}
                selection={true}
                labels={true}
                draggable={true}
                bounce={0.42}
                clickKick={true}
                intro="metrics"
                introDuration={1.6}
                guides={false}
                sweep={true}
                speed={0.9}
              />
            </div>

            <div className="mt-1 mb-6 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/80 backdrop-blur-sm border border-[#E4E0D6] text-[11px] font-semibold text-[#5E6F63] shadow-sm">
              <span className="w-2 h-2 rounded-full bg-[#C58A66] animate-pulse" />
              <span>Public Infrastructure Asset Monitoring System · Bengaluru (BBMP)</span>
            </div>
          </div>

          {/* Editorial Headline */}
          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-heading font-extrabold text-[#26302A] tracking-tight leading-[1.08] max-w-4xl mx-auto">
            Report, Route &amp; Verify Public Infrastructure Repairs.
          </h1>

          {/* Subtitle */}
          <p className="mt-5 text-base sm:text-lg text-[#4D5E52] max-w-2xl mx-auto leading-relaxed font-normal">
            Snap a geotagged photo in 60 seconds, classify defects with multimodal Vision AI, route deterministically across 8 BBMP zones, and verify repairs with paired before-and-after audits.
          </p>

          {/* Dual CTAs */}
          <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link to="/user/report" className="w-full sm:w-auto">
              <Button variant="clay" size="lg" className="w-full sm:w-auto gap-2.5 shadow-md hover:shadow-lg">
                <Camera className="w-5 h-5" />
                <span>Report Defect in 60s</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </Link>

            <Button
              variant="outline"
              size="lg"
              onClick={onOpenPwaModal}
              className="w-full sm:w-auto gap-2.5 bg-white/80 backdrop-blur-sm border-[#26302A]/30 text-[#26302A] hover:bg-white shadow-sm"
            >
              <Download className="w-5 h-5 text-[#C58A66]" />
              <span>Download Mobile App (PWA)</span>
            </Button>
          </div>

          {/* Monitored Asset Category Pills */}
          <div className="mt-10 flex flex-wrap items-center justify-center gap-2.5">
            {assetChips.map(({ icon: Icon, label }) => (
              <span
                key={label}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-white/75 backdrop-blur-sm border border-[#E4E0D6] text-xs font-medium text-[#26302A] shadow-sm"
              >
                <Icon className="w-3.5 h-3.5 text-[#C58A66]" />
                <span>{label}</span>
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== BENTO TELEMETRY STRIP ==================== */}
      <section className="max-w-7xl mx-auto px-6 lg:px-8 -mt-10 relative z-20">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          {stats.map((stat) => (
            <Card
              key={stat.label}
              variant="white"
              className="p-5 sm:p-6 border-[#E4E0D6] shadow-[0_6px_24px_rgba(38,48,42,0.05)] hover:-translate-y-0.5 transition-all"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5E6F63]">
                  {stat.label}
                </span>
                <Activity className="w-3.5 h-3.5 text-[#C58A66]" />
              </div>
              <div className={`text-3xl sm:text-4xl font-heading font-extrabold tracking-tight ${stat.accent}`}>
                {stat.value}
              </div>
              <p className="text-xs text-[#69786E] mt-1">{stat.sub}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* ==================== INTERACTIVE 4-STAGE PIPELINE ==================== */}
      <section className="max-w-7xl mx-auto px-6 lg:px-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#C58A66]">
              <Sparkles className="w-3.5 h-3.5" /> Interactive Architecture
            </span>
            <h2 className="text-3xl sm:text-4xl font-heading font-extrabold text-[#26302A] mt-2">
              End-to-End Civic Intelligence Pipeline
            </h2>
            <p className="text-sm sm:text-base text-[#5E6F63] mt-2">
              Explore how a single field photograph flows through Vision AI, PostGIS spatial routing, and closed-loop repair verification.
            </p>
          </div>
          <Link to="/user/map" className="shrink-0">
            <Button variant="stone" size="sm" className="gap-1.5">
              <MapPin className="w-4 h-4 text-[#C58A66]" />
              <span>Open Live BBMP Map</span>
            </Button>
          </Link>
        </div>

        {/* Stage Selector Tabs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          {stages.map((stage, idx) => {
            const isSelected = activeStage === idx;
            return (
              <button
                key={stage.title}
                onClick={() => setActiveStage(idx)}
                className={`group p-4 rounded-2xl text-left border transition-all ${
                  isSelected
                    ? 'bg-[#26302A] border-[#26302A] text-[#F6F4EF] shadow-md'
                    : 'bg-white border-[#E4E0D6] text-[#26302A] hover:border-[#A3AD9C] hover:bg-[#FAF9F5]'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span
                    className={`text-xs font-mono font-bold ${
                      isSelected ? 'text-[#C58A66]' : 'text-[#5E6F63]'
                    }`}
                  >
                    0{idx + 1}
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                      isSelected
                        ? 'bg-[#3D4B41] text-[#F6F4EF]'
                        : 'bg-[#EDE9E0] text-[#5E6F63]'
                    }`}
                  >
                    {stage.tag}
                  </span>
                </div>
                <h3 className="text-xs sm:text-sm font-heading font-bold line-clamp-1">
                  {stage.shortTitle}
                </h3>
              </button>
            );
          })}
        </div>

        {/* Active Stage Details Card */}
        <Card variant="white" className="p-6 sm:p-8 lg:p-10 border-[#E4E0D6] shadow-sm overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Visual Photo & Telemetry HUD */}
            <div className="lg:col-span-6">
              <div className="h-72 sm:h-88 rounded-2xl overflow-hidden border border-[#E4E0D6] bg-[#EDE9E0] relative group">
                <img
                  src={resolvePublicUrl(stages[activeStage].image)}
                  alt={stages[activeStage].title}
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-x-3 bottom-3 p-3.5 rounded-xl bg-[#1A221D]/90 backdrop-blur-md border border-white/10 text-[#F6F4EF] flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-xs font-semibold truncate">
                    {stages[activeStage].detail.metric}
                  </span>
                  <span className="text-[11px] font-mono text-[#A3AD9C]">
                    {stages[activeStage].detail.sub}
                  </span>
                </div>
              </div>
            </div>

            {/* Stage Description & JSON Telemetry */}
            <div className="lg:col-span-6 space-y-5">
              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase tracking-wider text-[#C58A66]">
                  <Cpu className="w-3.5 h-3.5" /> Stage 0{activeStage + 1} Architecture
                </span>
                <h3 className="text-2xl sm:text-3xl font-heading font-bold text-[#26302A]">
                  {stages[activeStage].title}
                </h3>
                <p className="text-sm sm:text-base text-[#5E6F63] leading-relaxed">
                  {stages[activeStage].description}
                </p>
              </div>

              {/* JSON Snippet Terminal */}
              <div className="rounded-2xl bg-[#1A221D] text-[#F6F4EF] p-4 sm:p-5 text-xs font-mono overflow-x-auto border border-[#34423A] shadow-inner">
                <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-[#34423A] text-[#A3AD9C]">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#C58A66]" />
                    <span>Telemetry Payload</span>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-[#26302A] text-[#A3AD9C]">
                    JSON Schema Verified
                  </span>
                </div>
                <pre className="leading-relaxed text-[#E4E0D6]">{stages[activeStage].detail.code}</pre>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link to="/user/report">
                  <Button variant="clay" size="sm" className="gap-1.5">
                    <span>Try This Stage</span>
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </Link>
                <Link to="/user/registry">
                  <Button variant="stone" size="sm">
                    Browse 16 Bengaluru Assets
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </Card>
      </section>

      {/* ==================== DUAL PIPELINE: CITIZENS VS OFFICIALS ==================== */}
      <section className="max-w-7xl mx-auto px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-12">
          <span className="text-xs font-bold uppercase tracking-wider text-[#C58A66]">
            Dual-Role Experience
          </span>
          <h2 className="text-3xl sm:text-4xl font-heading font-extrabold text-[#26302A] mt-2">
            Built for Citizens in the Field &amp; Ward Engineers
          </h2>
          <p className="text-sm sm:text-base text-[#5E6F63] mt-2">
            Real-time Supabase sync connects mobile citizen reporting directly to ward-scoped municipal command consoles.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8">
          {/* Citizen Card */}
          <Card variant="white" className="p-8 border-[#E4E0D6] flex flex-col justify-between space-y-6 shadow-sm hover:border-[#C58A66]/50">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="w-12 h-12 rounded-2xl bg-[#FAF4F0] border border-[#F2E4DC] flex items-center justify-center">
                  <Smartphone className="w-6 h-6 text-[#C58A66]" />
                </div>
                <span className="text-[11px] font-mono font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#EDE9E0] text-[#5E6F63]">
                  Field Portal
                </span>
              </div>
              <div>
                <h3 className="text-2xl font-heading font-bold text-[#26302A]">
                  Public Citizens Portal
                </h3>
                <p className="text-sm text-[#5E6F63] leading-relaxed mt-2">
                  Report civic hazards in seconds with camera EXIF GPS, strict public-infrastructure AI validation, and transparent before-and-after audit verification.
                </p>
              </div>

              <ul className="space-y-2.5 text-xs sm:text-sm text-[#26302A] pt-2">
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#5E6F63] shrink-0" />
                  <span>One-tap geotagged photo capture &amp; offline IndexedDB drafts</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#5E6F63] shrink-0" />
                  <span>Interactive 8-zone BBMP Leaflet map with severity pins</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#5E6F63] shrink-0" />
                  <span>16 Bengaluru flagship assets &amp; AI repair auditor</span>
                </li>
              </ul>
            </div>

            <div className="pt-6 border-t border-[#E4E0D6]">
              <Link to="/user">
                <Button variant="clay" size="md" className="w-full justify-center gap-2">
                  <span>Enter Citizen Portal</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </Link>
            </div>
          </Card>

          {/* Officials Card */}
          <Card variant="dark" className="p-8 flex flex-col justify-between space-y-6 shadow-md">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="w-12 h-12 rounded-2xl bg-[#34423A] border border-[#4D5E52] flex items-center justify-center">
                  <Shield className="w-6 h-6 text-[#C58A66]" />
                </div>
                <span className="text-[11px] font-mono font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#34423A] text-[#A3AD9C]">
                  Command Console
                </span>
              </div>
              <div>
                <h3 className="text-2xl font-heading font-bold text-[#F6F4EF]">
                  Municipal Officials Console
                </h3>
                <p className="text-sm text-[#C7CEB9] leading-relaxed mt-2">
                  Designed for BBMP Executive Engineers. Prioritizes live citizen tickets via Supabase Realtime, tracks SLA deadlines, and enforces AI repair audits.
                </p>
              </div>

              <ul className="space-y-2.5 text-xs sm:text-sm text-[#EDE9E0] pt-2">
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#C58A66] shrink-0" />
                  <span>Live Supabase Realtime ticket queue &amp; SLA countdowns</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#C58A66] shrink-0" />
                  <span>Before-and-after Vision AI audit with submission guard</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#C58A66] shrink-0" />
                  <span>Deterministic 8-zone PostGIS boundary dispatch</span>
                </li>
              </ul>
            </div>

            <div className="pt-6 border-t border-[#34423A]">
              <Link to="/official">
                <Button variant="clay" size="md" className="w-full justify-center gap-2">
                  <span>Access Municipal Console</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </Link>
            </div>
          </Card>
        </div>
      </section>

      {/* ==================== CALL TO ACTION BANNER ==================== */}
      <section className="max-w-5xl mx-auto px-6">
        <div className="relative overflow-hidden bg-[#EDE9E0] p-10 sm:p-14 rounded-3xl border border-[#D5CFBE] text-center space-y-6 shadow-sm">
          <div className="inline-flex items-center justify-center p-4 rounded-2xl bg-white border border-[#E4E0D6] shadow-sm">
            <StillPointLogo variant="mark" size={48} />
          </div>
          <h2 className="text-3xl sm:text-4xl font-heading font-extrabold text-[#26302A]">
            Ready to Monitor Your Municipal Ward?
          </h2>
          <p className="text-sm sm:text-base text-[#5E6F63] max-w-xl mx-auto">
            Experience civic asset intelligence firsthand. Sign in or launch instant demo accounts for both Citizens and Municipal Engineers.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
            <Link to="/login">
              <Button variant="clay" size="lg" className="gap-2">
                <span>Log In to Online Portal</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </Link>
            <Link to="/user/map">
              <Button variant="outline" size="lg" className="bg-white/70 border-[#D5CFBE]">
                Explore Live Map
              </Button>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
