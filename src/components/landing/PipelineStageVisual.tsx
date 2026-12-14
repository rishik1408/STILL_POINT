import { motion, AnimatePresence } from 'framer-motion';
import { MapPin, ScanLine, ShieldCheck, CheckCircle2, Camera, Navigation } from 'lucide-react';
import { resolvePublicUrl } from '@/lib/utils';

interface PipelineStageVisualProps {
  activeStage: number;
  image: string;
  title: string;
  metric: string;
  sub: string;
}

/**
 * Looping visual animation tailored to each of the 4 PIAMS pipeline stages.
 */
export function PipelineStageVisual({
  activeStage,
  image,
  title,
  metric,
  sub,
}: PipelineStageVisualProps) {
  return (
    <div className="h-72 sm:h-88 rounded-2xl overflow-hidden border border-[#E4E0D6] bg-[#1A221D] relative shadow-inner">
      <AnimatePresence mode="wait">
        <motion.div
          key={activeStage}
          initial={{ opacity: 0.4, scale: 1.03 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0.4 }}
          transition={{ duration: 0.35 }}
          className="w-full h-full relative"
        >
          <img
            src={resolvePublicUrl(image)}
            alt={title}
            className="w-full h-full object-cover"
          />

          {/* Stage 0: Camera Viewfinder + Pulsing EXIF GPS Lock */}
          {activeStage === 0 && (
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              {/* Viewfinder corner brackets */}
              <motion.div
                animate={{ scale: [1, 0.94, 1], opacity: [0.75, 1, 0.75] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                className="w-44 h-32 relative"
              >
                <span className="absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 border-[#C58A66] rounded-tl-md" />
                <span className="absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 border-[#C58A66] rounded-tr-md" />
                <span className="absolute bottom-0 left-0 w-5 h-5 border-b-2 border-l-2 border-[#C58A66] rounded-bl-md" />
                <span className="absolute bottom-0 right-0 w-5 h-5 border-b-2 border-r-2 border-[#C58A66] rounded-br-md" />
              </motion.div>

              {/* Pulsing GPS Pin */}
              <div className="absolute flex items-center justify-center">
                <motion.span
                  animate={{ scale: [0.8, 2.2], opacity: [0.7, 0] }}
                  transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
                  className="w-10 h-10 rounded-full bg-[#C58A66]/45 absolute"
                />
                <motion.div
                  animate={{ y: [0, -4, 0] }}
                  transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                  className="w-9 h-9 rounded-full bg-[#26302A]/90 border border-[#C58A66] text-[#C58A66] flex items-center justify-center shadow-lg"
                >
                  <MapPin className="w-4 h-4" />
                </motion.div>
              </div>

              {/* Top-left live EXIF badge */}
              <motion.div
                animate={{ opacity: [0.75, 1, 0.75] }}
                transition={{ duration: 1.6, repeat: Infinity }}
                className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-[#1A221D]/85 backdrop-blur-md border border-white/15 text-[10px] font-mono text-[#F6F4EF] flex items-center gap-1.5"
              >
                <Camera className="w-3 h-3 text-[#C58A66]" />
                <span>EXIF GPS LOCKED</span>
              </motion.div>
            </div>
          )}

          {/* Stage 1: Vision AI Laser Sweep + Bounding Box Detection */}
          {activeStage === 1 && (
            <div className="absolute inset-0 pointer-events-none">
              {/* Sweeping horizontal scan beam */}
              <motion.div
                animate={{ top: ['6%', '84%', '6%'] }}
                transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                className="absolute inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-[#C58A66] to-transparent shadow-[0_0_16px_3px_rgba(197,138,102,0.85)]"
              />

              {/* Bounding box highlight */}
              <motion.div
                animate={{
                  opacity: [0.4, 1, 1, 0.4],
                  scale: [0.97, 1, 1, 0.97],
                }}
                transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                className="absolute top-1/4 left-1/4 right-1/4 bottom-1/3 border-2 border-[#C58A66] rounded-xl bg-[#C58A66]/10"
              >
                <div className=" -top-6 left-0 absolute px-2 py-0.5 rounded bg-[#C58A66] text-white text-[10px] font-mono font-semibold flex items-center gap-1 shadow">
                  <ScanLine className="w-3 h-3" />
                  <span>Pothole · 94%</span>
                </div>
              </motion.div>

              {/* Severity meter */}
              <div className="absolute top-3 right-3 px-2.5 py-1.5 rounded-lg bg-[#1A221D]/85 backdrop-blur-md border border-white/15 text-[10px] font-mono text-[#F6F4EF]">
                <div className="flex items-center justify-between gap-3 mb-1">
                  <span>SEVERITY</span>
                  <span className="text-[#C58A66] font-bold">3 / 4</span>
                </div>
                <div className="w-24 h-1.5 rounded-full bg-white/15 overflow-hidden">
                  <motion.div
                    animate={{ width: ['15%', '78%', '78%', '15%'] }}
                    transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                    className="h-full bg-[#C58A66] rounded-full"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Stage 2: Deterministic PostGIS Ward Routing Pulse */}
          {activeStage === 2 && (
            <div className="absolute inset-0 pointer-events-none bg-[#1A221D]/35 backdrop-blur-[1px] flex items-center justify-center">
              <svg viewBox="0 0 320 180" className="w-full h-full max-w-md">
                {/* Stylized BBMP Ward Polygon */}
                <motion.polygon
                  points="45,45 145,30 190,85 130,135 55,115"
                  fill="rgba(94, 111, 99, 0.35)"
                  stroke="#A3AD9C"
                  strokeWidth="1.5"
                  strokeDasharray="4 3"
                  animate={{ fillOpacity: [0.25, 0.55, 0.25] }}
                  transition={{ duration: 2.5, repeat: Infinity }}
                />

                {/* Animated routing path */}
                <motion.path
                  d="M 105 88 Q 175 45 248 84"
                  fill="none"
                  stroke="#C58A66"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray="8 6"
                  animate={{ strokeDashoffset: [28, 0] }}
                  transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }}
                />

                {/* Origin GPS dot */}
                <circle cx="105" cy="88" r="5" fill="#C58A66" />
                <motion.circle
                  cx="105"
                  cy="88"
                  r="5"
                  fill="none"
                  stroke="#C58A66"
                  strokeWidth="1.5"
                  animate={{ r: [5, 16], opacity: [0.9, 0] }}
                  transition={{ duration: 1.6, repeat: Infinity }}
                />

                {/* Destination Ward Engineer Node */}
                <motion.g
                  animate={{ scale: [0.95, 1.06, 0.95] }}
                  transition={{ duration: 2.4, repeat: Infinity }}
                >
                  <circle cx="248" cy="84" r="14" fill="#26302A" stroke="#10B981" strokeWidth="2" />
                </motion.g>
              </svg>

              <motion.div
                animate={{ opacity: [0.8, 1, 0.8] }}
                transition={{ duration: 2, repeat: Infinity }}
                className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-[#1A221D]/90 border border-[#A3AD9C]/40 text-[10px] font-mono text-[#F6F4EF] flex items-center gap-1.5"
              >
                <Navigation className="w-3 h-3 text-[#C58A66]" />
                <span>ST_Contains → BBMP East</span>
              </motion.div>
            </div>
          )}

          {/* Stage 3: Paired Before/After Wipe & Verification Stamp */}
          {activeStage === 3 && (
            <div className="absolute inset-0 pointer-events-none">
              {/* Animated Before/After comparison divider */}
              <motion.div
                animate={{ left: ['12%', '88%', '12%'] }}
                transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
                className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_12px_rgba(255,255,255,0.9)] z-10"
              >
                <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-white text-[#26302A] shadow-md flex items-center justify-center text-[10px] font-bold">
                  ⇄
                </div>
              </motion.div>

              {/* Labels */}
              <span className="absolute top-3 left-3 px-2 py-0.5 rounded bg-[#1A221D]/85 text-[10px] font-mono text-[#E4E0D6]">
                BEFORE BASELINE
              </span>
              <span className="absolute top-3 right-3 px-2 py-0.5 rounded bg-[#059669]/90 text-[10px] font-mono text-white font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" /> AFTER REPAIR
              </span>

              {/* Pulsing Audit Stamp */}
              <motion.div
                animate={{ scale: [0.92, 1.03, 0.92], opacity: [0.85, 1, 0.85] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                className="absolute inset-0 flex items-center justify-center"
              >
                <div className="px-4 py-2 rounded-2xl bg-[#1A221D]/90 backdrop-blur-md border border-[#10B981]/60 text-[#F6F4EF] flex items-center gap-2 shadow-xl">
                  <ShieldCheck className="w-5 h-5 text-[#10B981]" />
                  <span className="text-xs font-heading font-bold tracking-wide">
                    VERIFIED CLOSED · 96%
                  </span>
                </div>
              </motion.div>
            </div>
          )}

          {/* Bottom Telemetry HUD */}
          <div className="absolute inset-x-3 bottom-3 p-3 rounded-xl bg-[#1A221D]/90 backdrop-blur-md border border-white/10 text-[#F6F4EF] flex flex-col sm:flex-row sm:items-center justify-between gap-1 z-20">
            <span className="text-xs font-semibold truncate">{metric}</span>
            <span className="text-[11px] font-mono text-[#A3AD9C]">{sub}</span>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
