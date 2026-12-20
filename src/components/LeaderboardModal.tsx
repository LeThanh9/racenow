import React, { useState } from 'react';
import { MapPin, Trophy, X } from 'lucide-react';
import type { Lang, SaveData, TrackId } from '../types/game';
import { UI_COPY } from '../data/i18n';
import { formatRaceTime, TRACKS } from '../data/tracks';

interface LeaderboardModalProps {
  save: SaveData;
  lang: Lang;
  initialTrackId: TrackId;
  onRequestGps: () => void;
  gpsBusy: boolean;
  gpsStatusMsg: string;
  onClose: () => void;
}

function getTier(idx: number, total: number): string {
  if (idx === 0) return 'S';
  if (idx <= Math.ceil(total * 0.35)) return 'A';
  if (idx <= Math.ceil(total * 0.7)) return 'B';
  return 'C';
}

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({
  save,
  lang,
  initialTrackId,
  onRequestGps,
  gpsBusy,
  gpsStatusMsg,
  onClose,
}) => {
  const [tab, setTab] = useState<TrackId>(initialTrackId);
  const rows = [...(save.records[tab] || [])].sort((a, b) => a.timeMs - b.timeMs);
  const t = UI_COPY[lang];

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/78 p-4">
      <div className="w-full max-w-xl max-h-[88vh] overflow-y-auto custom-scroll rounded-2xl border border-white/15 bg-[#0c1220] text-slate-100 shadow-2xl p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-base font-bold font-display text-white">
                {t.lbTitle}
              </h2>
              <p className="text-xs text-slate-400">
                {save.gps
                  ? `${t.lbRegion} ${save.gps.label} (${save.gps.lat.toFixed(2)}, ${save.gps.lon.toFixed(2)})`
                  : gpsStatusMsg || t.lbHint}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer"
            aria-label={t.back}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-black/40 border border-white/10">
            {TRACKS.map((tr) => (
              <button
                key={tr.id}
                onClick={() => setTab(tr.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  tab === tr.id
                    ? 'bg-amber-500 text-black'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {tr.name}
              </button>
            ))}
          </div>

          <button
            onClick={onRequestGps}
            disabled={gpsBusy}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <MapPin className="w-3.5 h-3.5" />
            {gpsBusy ? t.gpsLoading : t.gpsUpdate}
          </button>
        </div>

        <div className="space-y-1.5">
          {rows.slice(0, 10).map((entry, idx) => (
            <div
              key={`${entry.name}-${entry.timeMs}-${idx}`}
              className={`flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs ${
                entry.isPlayer
                  ? 'bg-emerald-500/18 border border-emerald-400/45 text-emerald-200'
                  : 'bg-white/5 text-slate-200'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-6 font-bold text-amber-400 font-mono-tabular">#{idx + 1}</span>
                <span className="w-5 text-center font-bold text-slate-300">
                  {getTier(idx, rows.length)}
                </span>
                <span className="font-semibold truncate">{entry.name}</span>
              </div>
              <div className="flex items-center gap-4 shrink-0">
                <span className="text-slate-400 hidden sm:inline">{entry.region}</span>
                <span className="font-bold font-mono-tabular text-white">
                  {formatRaceTime(entry.timeMs)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
