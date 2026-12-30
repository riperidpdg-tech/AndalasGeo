import React, { useEffect, useRef, useState } from 'react';
import { MapPin, Search, X } from 'lucide-react';
import { api } from '../lib/api';
import { CATEGORY_LABELS } from '../lib/format';
import { PoiItem } from '../shared/types';

interface AutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  onSelect: (poi: PoiItem) => void;
  placeholder?: string;
  label?: string;
  markerText?: string;
  markerColor?: string;
  onClear?: () => void;
}

export const AutocompleteInput: React.FC<AutocompleteInputProps> = ({
  value,
  onChange,
  onSelect,
  placeholder = 'Cari alamat atau hub Jabodetabek...',
  label,
  markerText,
  markerColor = '#0F766E',
  onClear,
}) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<PoiItem[]>([]);
  const [loading, setLoading] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.autocomplete(value, 7);
        setItems(res.results);
      } catch {
        setItems([]);
      } finally {
        setLoading(false);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [value, open]);

  return (
    <div ref={wrapperRef} className="relative w-full">
      {label && (
        <label className="block text-xs font-medium text-[#475569] mb-1">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <div className="absolute left-2.5 flex items-center pointer-events-none">
          {markerText ? (
            <span
              className="w-5 h-5 rounded-md text-[10px] font-semibold text-white flex items-center justify-center tabular-nums"
              style={{ backgroundColor: markerColor }}
            >
              {markerText}
            </span>
          ) : (
            <Search className="w-3.5 h-3.5 text-[#64748B]" />
          )}
        </div>
        <input
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          placeholder={placeholder}
          className={`w-full ${markerText ? 'pl-9' : 'pl-8'} pr-8 py-2 text-sm bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E] transition-colors`}
        />
        {(value || onClear) && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              onClear?.();
              setOpen(false);
            }}
            className="absolute right-2 p-1 text-[#64748B] hover:text-[#0F172A] rounded transition-colors"
            title="Hapus"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute z-40 mt-1 w-full bg-white border border-[#E2E8F0] rounded-lg shadow-lg max-h-64 overflow-y-auto">
          {loading ? (
            <div className="px-3 py-2.5 text-xs text-[#64748B]">Mencari alamat...</div>
          ) : items.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-[#64748B]">Tidak ada alamat cocok di Jabodetabek.</div>
          ) : (
            items.map((poi) => (
              <button
                key={poi.id}
                type="button"
                onClick={() => {
                  onSelect(poi);
                  setOpen(false);
                }}
                className="w-full text-left px-3 py-2 hover:bg-[#F8FAFC] border-b border-[#F1F5F9] last:border-b-0 flex items-start gap-2.5 transition-colors"
              >
                <MapPin className="w-3.5 h-3.5 text-[#0F766E] mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#0F172A] truncate">{poi.name}</div>
                  <div className="text-[11px] text-[#64748B] truncate">
                    {CATEGORY_LABELS[poi.category] || poi.category} · {poi.district}, {poi.city}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};
