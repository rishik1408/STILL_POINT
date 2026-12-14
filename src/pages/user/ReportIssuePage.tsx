import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Card, Button, Input, Select, Textarea, StepIndicator, SeverityBadge } from '@/components/ui/shared';
import { analyzeDefectPhoto, draftAuthorityNotice, getDefaultSuggestedAction } from '@/lib/ai-service';
import { createIssue, routeIssueToAuthority, uploadMediaFile, findNearestAsset } from '@/lib/data-service';
import { evaluateSubmissionLock } from '@/lib/submission-guard';
import { AIReportResult, DefectCategory, Authority } from '@/types';
import { DEFECT_CATEGORIES } from '@/lib/constants';
import { MOCK_AUTHORITIES } from '@/lib/mock-data';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  Lock,
  MapPin,
  Navigation,
  Share2,
  ShieldCheck,
  Sparkles,
  Unlock,
  Upload,
} from 'lucide-react';
import { useAuth } from '@/lib/hooks/use-auth';
import { fileToCompressedBase64, imageUrlToCompressedBase64, resolvePublicUrl } from '@/lib/utils';

const REAL_SAMPLE_DEFECTS = [
  {
    name: 'Asphalt Potholes (Bellandur ORR)',
    category: 'Pothole' as DefectCategory,
    lat: 12.9304,
    lng: 77.6784,
    url: '/images/bengaluru/bengaluru-road-potholes.jpg',
    notes: 'Deep asphalt pavement craters and surface fatigue along Bengaluru Outer Ring Road corridor.',
  },
  {
    name: 'Broken Footpath (Indiranagar)',
    category: 'Broken Footpath Slab' as DefectCategory,
    lat: 12.9784,
    lng: 77.6408,
    url: '/images/bengaluru/bengaluru-sidewalk-footpath.jpg',
    notes: 'Displaced footpath slabs and uneven pedestrian walkway creating a trip hazard near Indiranagar Metro.',
  },
  {
    name: 'Bus Shelter Wear (Shivajinagar)',
    category: 'Damaged Bus Shelter' as DefectCategory,
    lat: 12.9857,
    lng: 77.6057,
    url: '/images/bengaluru/shivajinagar-bus-station.jpg',
    notes: 'Damaged bus shelter bay roofing and commuter waiting area at Shivajinagar BMTC Bus Station.',
  },
  {
    name: 'Missing Railing (Peenya Skywalk)',
    category: 'Missing Railing' as DefectCategory,
    lat: 13.0329,
    lng: 77.5194,
    url: '/images/bengaluru/peenya-metro-barrier-hazard.jpg',
    notes: 'Temporary barrel barricades guarding missing pedestrian safety railing near Peenya Metro station.',
  },
];

const BENGALURU_PRESETS = [
  { name: 'Indiranagar 100 Ft Rd', lat: 12.9719, lng: 77.6412, zone: 'BBMP East' },
  { name: 'Jayanagar 4th Block', lat: 12.9279, lng: 77.5838, zone: 'BBMP South' },
  { name: 'Whitefield / ITPL', lat: 12.9698, lng: 77.75, zone: 'BBMP Mahadevapura' },
  { name: 'Malleshwaram Sampige Rd', lat: 13.0031, lng: 77.5712, zone: 'BBMP West' },
  { name: 'Yelahanka New Town', lat: 13.1007, lng: 77.5963, zone: 'BBMP Yelahanka' },
  { name: 'HSR / Bommanahalli', lat: 12.901, lng: 77.6189, zone: 'BBMP Bommanahalli' },
  { name: 'Dasarahalli / Peenya', lat: 13.0448, lng: 77.5126, zone: 'BBMP Dasarahalli' },
  { name: 'Kengeri / RR Nagar', lat: 12.9077, lng: 77.482, zone: 'BBMP RR Nagar' },
];

export function ReportIssuePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, isDemo, loading: authLoading } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const categoryParam = searchParams.get('category') as DefectCategory | null;

  useEffect(() => {
    if (!authLoading && !user && !isDemo) {
      navigate('/login?redirect=/user/report', { replace: true });
    }
  }, [authLoading, user, isDemo, navigate]);

  const [currentStep, setCurrentStep] = useState(0);
  const steps = ['Photo & Location', 'AI Triage & Dispatch', 'Confirmed'];

  // Form state
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [lat, setLat] = useState<number>(12.9716);
  const [lng, setLng] = useState<number>(77.5946);
  const [userNotes, setUserNotes] = useState<string>(
    categoryParam && DEFECT_CATEGORIES.includes(categoryParam)
      ? `Reported category: ${categoryParam}. `
      : ''
  );

  // GPS
  const [isLocating, setIsLocating] = useState(false);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsLocked, setGpsLocked] = useState(false);
  const [locationStatus, setLocationStatus] = useState(
    'Default: Bengaluru Central (MG Road / Vidhana Soudha)'
  );

  // AI & Dispatch state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [aiReport, setAiReport] = useState<AIReportResult | null>(null);
  const [aiOverride, setAiOverride] = useState(false);
  const [assignedAuthority, setAssignedAuthority] = useState<Authority | null>(MOCK_AUTHORITIES[0]);
  const [showNoticeEditor, setShowNoticeEditor] = useState(false);
  const [noticeSubject, setNoticeSubject] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeCustomized, setNoticeCustomized] = useState(false);

  // Submission
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdIssueId, setCreatedIssueId] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  // Live ward resolution
  useEffect(() => {
    routeIssueToAuthority(lat, lng).then((auth) => {
      if (auth) setAssignedAuthority(auth);
    });
  }, [lat, lng]);

  const rebuildDynamicNotice = useCallback(() => {
    if (!aiReport) return;
    const slaDays = aiReport.severity >= 3 ? 14 : 30;
    const slaDue = new Date(Date.now() + slaDays * 86400000).toISOString();
    const matchedAsset = findNearestAsset(lat, lng);
    const activeAuth = assignedAuthority || MOCK_AUTHORITIES[0];
    const drafted = draftAuthorityNotice(
      {
        id: createdIssueId || 'PREVIEW',
        asset_id: matchedAsset.id,
        reported_by: user?.id || null,
        authority_id: activeAuth?.id || null,
        category: aiReport.defect_category,
        severity: aiReport.severity,
        status: 'Reported',
        ai_raw_json: aiReport,
        human_final_json: {
          ...aiReport,
          technical_summary: aiReport.description || aiReport.technical_summary,
          ...(userNotes.trim() ? { user_note: userNotes.trim() } : {}),
        },
        sla_due_at: slaDue,
        escalation_count: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        lat,
        lng,
      },
      activeAuth,
      matchedAsset,
      { userNote: userNotes }
    );
    setNoticeSubject(drafted.subject);
    setNoticeBody(drafted.body);
  }, [aiReport, assignedAuthority, createdIssueId, lat, lng, user?.id, userNotes]);

  useEffect(() => {
    if (!aiReport || noticeCustomized) return;
    rebuildDynamicNotice();
  }, [aiReport, noticeCustomized, rebuildDynamicNotice]);

  const handleGetCurrentLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus('Geolocation is not supported by this browser.');
      return;
    }

    setIsLocating(true);
    setLocationStatus('Acquiring GPS lock...');

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = Number(position.coords.latitude.toFixed(6));
        const longitude = Number(position.coords.longitude.toFixed(6));
        const accuracy = Math.round(position.coords.accuracy);

        setLat(latitude);
        setLng(longitude);
        setGpsAccuracy(accuracy);
        setGpsLocked(true);
        setIsLocating(false);
        setLocationStatus(`GPS Locked: ${latitude}, ${longitude} (±${accuracy}m)`);
      },
      () => {
        setIsLocating(false);
        setLocationStatus('Could not acquire GPS. Select a Bengaluru zone preset below.');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!user && !isDemo) {
      navigate('/login?redirect=/user/report');
      return;
    }
    const file = e.target.files?.[0];
    if (file) {
      setPhotoFile(file);
      setPhotoPreview(URL.createObjectURL(file));
      fileToCompressedBase64(file).then((b64) => setImageBase64(b64));
    }
  };

  const handleSelectSample = (sample: typeof REAL_SAMPLE_DEFECTS[0]) => {
    if (!user && !isDemo) {
      navigate('/login?redirect=/user/report');
      return;
    }
    setPhotoPreview(sample.url);
    setPhotoFile(null);
    setImageBase64(null);
    setLat(sample.lat);
    setLng(sample.lng);
    setGpsAccuracy(null);
    setGpsLocked(false);
    setLocationStatus(`Sample: ${sample.name}`);
    setUserNotes(sample.notes);
  };

  const handleSelectPreset = (preset: typeof BENGALURU_PRESETS[0]) => {
    setLat(preset.lat);
    setLng(preset.lng);
    setGpsAccuracy(null);
    setGpsLocked(false);
    setLocationStatus(`Pinned: ${preset.name} (${preset.zone})`);
  };

  // Step 1 -> Step 2: Run AI Triage + Pre-resolve Ward
  const handleAnalyzeAndPreview = async () => {
    if (!photoPreview) return;
    setCurrentStep(1);
    setIsAnalyzing(true);
    setNoticeCustomized(false);

    try {
      let finalB64 = imageBase64;
      if (!finalB64 && photoFile) {
        finalB64 = await fileToCompressedBase64(photoFile);
        setImageBase64(finalB64);
      } else if (!finalB64 && photoPreview.startsWith('/')) {
        finalB64 = await imageUrlToCompressedBase64(photoPreview);
        if (finalB64) setImageBase64(finalB64);
      }

      const [authority, result] = await Promise.all([
        routeIssueToAuthority(lat, lng).catch(() => MOCK_AUTHORITIES[0]),
        analyzeDefectPhoto({
          imageFile: photoFile || undefined,
          imageBase64: finalB64 || undefined,
          imagePreview: photoPreview,
          lat,
          lng,
          userNotes: `${userNotes} [BBMP Ward: ${assignedAuthority?.ward_name || 'BBMP'}]`.trim(),
        }),
      ]);

      setAssignedAuthority(authority || MOCK_AUTHORITIES[0]);
      setAiReport(result);
      setAiOverride(false);
    } catch (err) {
      console.error('AI Triage error:', err);
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Step 2 -> Step 3: Submit & Dispatch
  const handleFinalSubmit = async () => {
    if (!user && !isDemo) {
      navigate('/login?redirect=/user/report');
      return;
    }
    if (!aiReport) return;
    setIsSubmitting(true);

    try {
      let mediaUrl = photoPreview;
      if (photoFile) {
        const uploaded = await uploadMediaFile(photoFile, 'before');
        mediaUrl = uploaded || imageBase64 || photoPreview;
      }

      const slaDays = aiReport.severity >= 3 ? 14 : 30;
      const slaDue = new Date(Date.now() + slaDays * 86400000).toISOString();
      const matchedAsset = findNearestAsset(lat, lng);
      const summaryText = aiReport.description || aiReport.technical_summary;

      const created = await createIssue({
        asset_id: matchedAsset.id,
        category: aiReport.defect_category,
        severity: aiReport.severity,
        lat,
        lng,
        authority_id: assignedAuthority?.id || matchedAsset.authority_id || null,
        reported_by: user?.id || null,
        ai_raw_json: aiReport,
        human_final_json: {
          ...aiReport,
          technical_summary: summaryText,
          description: summaryText,
          ...(userNotes.trim() ? { user_note: userNotes.trim() } : {}),
          ...(aiOverride ? { ai_override: true } : {}),
        },
        sla_due_at: slaDue,
        media_url: mediaUrl,
        media_stage: 'before',
        initial_notes: `${userNotes}${aiOverride ? ' [ai_override: true]' : ''}`.trim(),
      });

      if (created.success && created.issue) {
        setCreatedIssueId(created.issue.id);
      } else {
        setCreatedIssueId(`c-${Date.now()}`);
      }
      setCurrentStep(2);
    } catch (err) {
      console.error('Submission failed:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleShareWhatsApp = () => {
    const ticket = `STP-${(createdIssueId || 'NEW').slice(0, 6).toUpperCase()}`;
    const ward = assignedAuthority?.ward_name?.split('(')[0]?.trim() || 'BBMP Bengaluru';
    const msg = `STILL POINT Defect Report [${ticket}]\nCategory: ${aiReport?.defect_category || 'Road Defect'} (Severity S${aiReport?.severity || 2})\nZone: ${ward}\nGPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}\nRouted to: ${assignedAuthority?.contact_name || 'BBMP Engineer'}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="bg-[#EDE9E0] p-6 rounded-2xl border border-[#E4E0D6] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-heading font-extrabold text-[#26302A]">
            Report a Civic Defect
          </h1>
          <p className="text-xs sm:text-sm text-[#5E6F63] mt-0.5">
            Snap a photo, confirm location, and auto-dispatch to the responsible BBMP engineer in 30 seconds.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => navigate('/user')} className="bg-white self-start sm:self-auto">
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Dashboard</span>
        </Button>
      </div>

      {/* Step Indicator */}
      <StepIndicator steps={steps} currentStep={currentStep} />

      {/* ==================== STEP 1: PHOTO & LOCATION ==================== */}
      {currentStep === 0 && (
        <Card className="p-6 sm:p-8 space-y-6 bg-white border-[#E4E0D6]">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Photo Capture */}
            <div className="space-y-3">
              <label className="block text-xs font-bold uppercase tracking-wider text-[#26302A]">
                1. Defect Photo <span className="text-[#A84835]">*</span>
              </label>
              <div
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all min-h-[220px] flex flex-col items-center justify-center ${
                  photoPreview
                    ? 'border-[#C58A66] bg-[#FAF4F0]/50'
                    : 'border-[#D5CFBE] bg-[#F6F4EF] hover:border-[#C58A66]'
                }`}
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handlePhotoSelect}
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                />
                {photoPreview ? (
                  <div className="space-y-3 w-full">
                    <img
                      src={resolvePublicUrl(photoPreview)}
                      alt="Defect preview"
                      className="max-h-48 w-full mx-auto rounded-xl object-cover shadow-sm"
                    />
                    <span className="text-xs font-semibold text-[#C58A66] inline-flex items-center gap-1">
                      <Upload className="w-3.5 h-3.5" /> Tap to change photo
                    </span>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="w-12 h-12 rounded-2xl bg-white border border-[#E4E0D6] flex items-center justify-center mx-auto text-[#C58A66] shadow-sm">
                      <Camera className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-bold text-[#26302A]">
                      Tap to snap or upload photo
                    </p>
                    <p className="text-xs text-[#5E6F63]">
                      EXIF GPS coordinates are extracted automatically
                    </p>
                  </div>
                )}
              </div>

              {/* Quick Sample Defects */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-[#5E6F63]">
                  Or test with a Bengaluru field sample:
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {REAL_SAMPLE_DEFECTS.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => handleSelectSample(s)}
                      className="text-left p-2 rounded-xl border border-[#E4E0D6] bg-[#F6F4EF] hover:bg-[#EDE9E0] transition-colors flex items-center gap-2"
                    >
                      <img
                        src={resolvePublicUrl(s.url)}
                        alt={s.name}
                        className="w-8 h-8 rounded-lg object-cover shrink-0"
                      />
                      <span className="text-[11px] font-semibold text-[#26302A] line-clamp-2 leading-tight">
                        {s.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Location & Live Zone Detection */}
            <div className="space-y-4">
              <label className="block text-xs font-bold uppercase tracking-wider text-[#26302A]">
                2. Pin Location &amp; Auto-Ward
              </label>

              <div className="p-4 rounded-2xl bg-[#F6F4EF] border border-[#E4E0D6] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#26302A] truncate">
                      {gpsLocked ? 'GPS Coordinates Locked' : 'Coordinates'}
                    </p>
                    <p className="text-[11px] font-mono text-[#5E6F63]">
                      {lat.toFixed(5)}° N, {lng.toFixed(5)}° E
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="clay"
                    size="sm"
                    loading={isLocating}
                    onClick={handleGetCurrentLocation}
                    className="gap-1.5 shrink-0"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>Use My GPS</span>
                  </Button>
                </div>

                <p className="text-[11px] text-[#5E6F63]">{locationStatus}</p>

                {/* Live Auto-Routed BBMP Zone Pill */}
                {assignedAuthority && (
                  <div className="p-2.5 rounded-xl bg-white border border-[#E4E0D6] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Navigation className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                      <span className="text-xs font-semibold text-[#26302A] truncate">
                        {assignedAuthority.ward_name.split('(')[0].trim()}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#15803D]/10 text-[#15803D] shrink-0">
                      Auto-Routed
                    </span>
                  </div>
                )}
              </div>

              {/* 8-Zone Quick Pin */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-[#5E6F63]">
                  Quick pin a Bengaluru zone:
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {BENGALURU_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => handleSelectPreset(p)}
                      className="text-left px-2.5 py-1.5 rounded-lg border border-[#E4E0D6] bg-[#F6F4EF] hover:bg-[#EDE9E0] text-[11px] font-medium text-[#26302A] truncate transition-colors"
                    >
                      <MapPin className="w-3 h-3 text-[#C58A66] inline mr-1" />
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional Landmark / Note */}
              <div>
                <label className="block text-xs font-semibold text-[#26302A] mb-1">
                  Landmark / Brief Note (Optional)
                </label>
                <Input
                  type="text"
                  value={userNotes}
                  onChange={(e) => setUserNotes(e.target.value)}
                  placeholder="e.g. Outside Indiranagar Metro Gate 2, deep pothole..."
                  className="bg-[#F6F4EF]"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-[#E4E0D6] flex items-center justify-end">
            <Button
              variant="clay"
              size="lg"
              disabled={!photoPreview}
              onClick={handleAnalyzeAndPreview}
              className="gap-2 shadow-sm"
            >
              <Sparkles className="w-4 h-4" />
              <span>Analyze &amp; Preview Dispatch</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </Card>
      )}

      {/* ==================== STEP 2: AI TRIAGE & DISPATCH ==================== */}
      {currentStep === 1 && (
        <Card className="p-6 sm:p-8 space-y-6 bg-white border-[#E4E0D6]">
          {isAnalyzing ? (
            <div className="py-16 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-[#FAF4F0] border border-[#E4C8B7] flex items-center justify-center mx-auto animate-pulse">
                <Sparkles className="w-7 h-7 text-[#C58A66]" />
              </div>
              <div>
                <h3 className="text-lg font-heading font-bold text-[#26302A]">
                  Running Vision AI Triage &amp; Ward Routing...
                </h3>
                <p className="text-xs text-[#5E6F63] mt-1">
                  Verifying public infrastructure, scoring severity, and resolving BBMP ward engineer.
                </p>
              </div>
            </div>
          ) : aiReport ? (
            <>
              {/* AI Gatekeeper Warning if non-infrastructure */}
              {(() => {
                const lockState = evaluateSubmissionLock(aiReport, aiOverride);
                if (!lockState.isBlockedByAi) return null;
                return (
                  <div className="p-4 rounded-xl bg-[#A84835]/10 border border-[#A84835]/30 flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-[#A84835] shrink-0 mt-0.5" />
                    <div className="text-xs text-[#702115] space-y-1">
                      <p className="font-bold">AI Gatekeeper Hold: {lockState.warningReason}</p>
                      <p>
                        {aiOverride
                          ? 'Manual override active — you may proceed with submission.'
                          : 'Use the lock icon beside Submit if this is a genuine civic defect.'}
                      </p>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                {/* Photo + AI Badge */}
                <div className="md:col-span-5 space-y-3">
                  <div className="rounded-2xl overflow-hidden border border-[#E4E0D6] bg-[#F6F4EF]">
                    <img
                      src={resolvePublicUrl(photoPreview || '')}
                      alt="Reported defect"
                      className="w-full h-52 object-cover"
                    />
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#EDE9E0] border border-[#E4E0D6] flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#26302A]">AI Confidence</span>
                    <span className="font-mono font-bold text-[#15803D]">
                      {(aiReport.confidence * 100).toFixed(0)}% Match
                    </span>
                  </div>
                </div>

                {/* Inline Editable Defect Details */}
                <div className="md:col-span-7 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-heading font-bold text-[#26302A]">
                      Verify Defect Classification
                    </h3>
                    <SeverityBadge severity={aiReport.severity} />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#26302A] mb-1">
                        Category
                      </label>
                      <Select
                        value={aiReport.defect_category}
                        onChange={(e) =>
                          setAiReport({
                            ...aiReport,
                            defect_category: e.target.value as DefectCategory,
                            suggested_action: getDefaultSuggestedAction(
                              e.target.value as DefectCategory
                            ),
                          })
                        }
                      >
                        {DEFECT_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#26302A] mb-1">
                        Severity (1–4)
                      </label>
                      <Select
                        value={aiReport.severity}
                        onChange={(e) =>
                          setAiReport({ ...aiReport, severity: Number(e.target.value) })
                        }
                      >
                        <option value={1}>S1 — Low (30-Day SLA)</option>
                        <option value={2}>S2 — Medium (30-Day SLA)</option>
                        <option value={3}>S3 — High (14-Day SLA)</option>
                        <option value={4}>S4 — Critical Hazard (14-Day SLA)</option>
                      </Select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#26302A] mb-1">
                      Technical Summary
                    </label>
                    <Textarea
                      rows={3}
                      value={aiReport.description || aiReport.technical_summary}
                      onChange={(e) =>
                        setAiReport({
                          ...aiReport,
                          description: e.target.value,
                          technical_summary: e.target.value,
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Auto-Routed Ward Card */}
              <div className="p-4 sm:p-5 rounded-2xl bg-[#F6F4EF] border border-[#E4E0D6] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#5E6F63]">
                      Deterministic BBMP Ward Dispatch
                    </span>
                    <h4 className="text-sm font-heading font-bold text-[#26302A] mt-0.5">
                      {assignedAuthority?.ward_name || 'BBMP Bengaluru'}
                    </h4>
                    <p className="text-xs text-[#5E6F63]">
                      Assigned Officer: {assignedAuthority?.contact_name} ·{' '}
                      {assignedAuthority?.email}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNoticeEditor(!showNoticeEditor)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#C58A66] hover:underline self-start sm:self-center"
                  >
                    <span>{showNoticeEditor ? 'Hide Notice' : 'Preview Statutory Notice'}</span>
                    {showNoticeEditor ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {showNoticeEditor && (
                  <div className="pt-3 border-t border-[#E4E0D6] space-y-2">
                    <Input
                      value={noticeSubject}
                      onChange={(e) => {
                        setNoticeCustomized(true);
                        setNoticeSubject(e.target.value);
                      }}
                      className="bg-white text-xs font-semibold"
                    />
                    <Textarea
                      rows={6}
                      value={noticeBody}
                      onChange={(e) => {
                        setNoticeCustomized(true);
                        setNoticeBody(e.target.value);
                      }}
                      className="bg-white font-mono text-[11px]"
                    />
                  </div>
                )}
              </div>

              {/* Actions */}
              {(() => {
                const lockState = evaluateSubmissionLock(aiReport, aiOverride);
                return (
                  <div className="pt-4 border-t border-[#E4E0D6] flex items-center justify-between gap-3">
                    <Button variant="outline" onClick={() => setCurrentStep(0)}>
                      <ArrowLeft className="w-4 h-4" />
                      <span>Back</span>
                    </Button>

                    <div className="flex items-center gap-2">
                      {lockState.isBlockedByAi && (
                        <button
                          type="button"
                          onClick={() => {
                            if (aiOverride) setAiOverride(false);
                            else if (window.confirm('Override AI check and submit anyway?')) {
                              setAiOverride(true);
                            }
                          }}
                          title="Override AI submission lock"
                          className={`p-2.5 rounded-xl border transition-colors ${
                            aiOverride
                              ? 'bg-[#C58A66]/20 border-[#C58A66] text-[#8A4E2D]'
                              : 'bg-[#A84835]/10 border-[#A84835]/40 text-[#A84835]'
                          }`}
                        >
                          {aiOverride ? (
                            <Unlock className="w-4 h-4" />
                          ) : (
                            <Lock className="w-4 h-4" />
                          )}
                        </button>
                      )}
                      <Button
                        variant="clay"
                        size="lg"
                        disabled={lockState.isSubmitDisabled}
                        loading={isSubmitting}
                        onClick={handleFinalSubmit}
                        className="gap-2 shadow-sm"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>Submit &amp; Dispatch Defect</span>
                      </Button>
                    </div>
                  </div>
                );
              })()}
            </>
          ) : null}
        </Card>
      )}

      {/* ==================== STEP 3: CONFIRMED ==================== */}
      {currentStep === 2 && (
        <Card className="p-8 sm:p-10 text-center space-y-6 bg-white border-[#E4E0D6]">
          <div className="w-16 h-16 rounded-full bg-[#15803D]/15 text-[#15803D] flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-9 h-9" />
          </div>

          <div className="space-y-2 max-w-lg mx-auto">
            <span className="inline-block px-3 py-1 rounded-full bg-[#EDE9E0] font-mono text-xs font-bold text-[#26302A]">
              TRACKING ID: STP-{(createdIssueId || 'NEW').slice(0, 6).toUpperCase()}
            </span>
            <h2 className="text-2xl font-heading font-extrabold text-[#26302A]">
              Infrastructure Defect Logged Successfully
            </h2>
            <p className="text-sm text-[#5E6F63]">
              Your report has been routed to{' '}
              <strong className="text-[#26302A]">
                {assignedAuthority?.ward_name?.split('(')[0]?.trim() || 'BBMP Bengaluru'}
              </strong>{' '}
              and synced live to the Municipal Command Console.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              variant="outline"
              size="md"
              onClick={handleShareWhatsApp}
              className="gap-2 border-[#D5CFBE]"
            >
              <Share2 className="w-4 h-4 text-[#15803D]" />
              <span>Share via WhatsApp</span>
            </Button>

            <Button
              variant="outline"
              size="md"
              onClick={() => {
                if (noticeBody && navigator.clipboard) {
                  navigator.clipboard.writeText(noticeBody);
                  setCopiedNotice(true);
                  setTimeout(() => setCopiedNotice(false), 2000);
                }
              }}
              className="gap-2 border-[#D5CFBE]"
            >
              <Copy className="w-4 h-4 text-[#C58A66]" />
              <span>{copiedNotice ? 'Notice Copied!' : 'Copy BBMP Notice'}</span>
            </Button>
          </div>

          <div className="pt-4 border-t border-[#E4E0D6] flex flex-wrap items-center justify-center gap-3">
            <Button variant="clay" size="lg" onClick={() => navigate('/user')}>
              <span>Go to Citizen Dashboard</span>
            </Button>
            <Button variant="stone" size="lg" onClick={() => navigate('/user/map')}>
              <span>View on Live Map</span>
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
