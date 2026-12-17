'use client';

import { useState, useEffect } from 'react';
import {
  ChevronLeft, ChevronRight, Users, DollarSign, MessageSquarePlus,
  Copy, Check, X, AlertTriangle, ExternalLink,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Reserva } from '@/lib/types';
import { formatDate, formatARS, getNights } from '@/lib/utils';
import { getFeriadosDelAnio } from '@/lib/feriados';
import { enviarConsulta } from '@/actions/consultas';

const TARIFA_USD_DEFAULT = 29;

const DIAS_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const DIAS  = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const DIAS_FULL = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const MESES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function toStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function buildWeeks(year: number, month: number): Date[][] {
  const firstDay = new Date(year, month, 1);
  const offset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const flat: Date[] = [];
  for (let i = offset; i > 0; i--) flat.push(new Date(year, month, 1 - i));
  for (let d = 1; d <= daysInMonth; d++) flat.push(new Date(year, month, d));
  let extra = 1;
  while (flat.length % 7 !== 0) flat.push(new Date(year, month + 1, extra++));
  const weeks: Date[][] = [];
  for (let i = 0; i < flat.length; i += 7) weeks.push(flat.slice(i, i + 7));
  return weeks;
}

const ESTILO_PAGADO   = { bar: 'bg-emerald-500 text-white',   dot: 'bg-emerald-500', mini: 'bg-emerald-400' };
const ESTILO_PENDIENTE = { bar: 'bg-amber-400 text-amber-900', dot: 'bg-amber-400',   mini: 'bg-amber-400'   };

function getEstilo(r: Reserva) {
  return (!r.saldo_pagado && (r.saldo_pendiente ?? 0) > 0) ? ESTILO_PENDIENTE : ESTILO_PAGADO;
}

function getSpans(week: Date[], reservas: Reserva[]) {
  const ws = toStr(week[0]);
  const we = toStr(week[6]);
  return reservas
    .filter((r) => r.fecha_inicio <= we && r.fecha_fin >= ws)
    .map((r) => {
      const cs = r.fecha_inicio < ws ? ws : r.fecha_inicio;
      const ce = r.fecha_fin > we ? we : r.fecha_fin;
      const startCol = week.findIndex((d) => toStr(d) === cs);
      const endCol   = week.findIndex((d) => toStr(d) === ce);
      return {
        r,
        startCol: startCol === -1 ? 0 : startCol,
        endCol:   endCol   === -1 ? 6 : endCol,
        showName: r.fecha_inicio >= ws,
        roundL:   r.fecha_inicio >= ws,
        roundR:   r.fecha_fin    <= we,
      };
    });
}

function reservaEnDia(dateStr: string, reservas: Reserva[]): Reserva | null {
  return reservas.find((r) => r.fecha_inicio <= dateStr && r.fecha_fin >= dateStr) ?? null;
}

function Counter({
  value,
  onChange,
  min = 0,
  max = 20,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        className="w-7 h-7 flex items-center justify-center rounded-full border border-slate-300 text-slate-700 font-bold text-base hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
      >
        −
      </button>
      <span className="w-6 text-center font-semibold text-sm text-slate-800">{value}</span>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        className="w-7 h-7 flex items-center justify-center rounded-full border border-slate-300 text-slate-700 font-bold text-base hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
      >
        +
      </button>
    </div>
  );
}

// ── Cotizador / Consulta rápida ───────────────────────────────────────────────

function CotizadorPanel({
  startDate,
  endDate,
  reservas,
  todayStr,
  onClear,
}: {
  startDate: string | null;
  endDate: string | null;
  reservas: Reserva[];
  todayStr: string;
  onClear: () => void;
}) {
  const router = useRouter();
  const [adultos, setAdultos] = useState(2);
  const [ninos, setNinos] = useState(0);
  const [tarifaUsd, setTarifaUsd] = useState(String(TARIFA_USD_DEFAULT));
  const [cotizacion, setCotizacion] = useState<number | null>(null);

  const [mostrarConsulta, setMostrarConsulta] = useState(false);
  const [nombre, setNombre] = useState('');
  const [llegadaTarde, setLlegadaTarde] = useState(false);
  const [notas, setNotas] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [consultaOk, setConsultaOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    setConsultaOk(false);
    setError(null);
  }, [startDate, endDate]);

  useEffect(() => {
    if (!startDate || cotizacion !== null) return;
    fetch(`/api/cotizacion?fecha=${todayStr}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.cotizacion) setCotizacion(data.cotizacion);
      })
      .catch(() => {});
  }, [startDate, todayStr, cotizacion]);

  if (!startDate) {
    return (
      <div className="card px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>Tocá una fecha de ingreso y otra de salida en el calendario para calcular precio, personas y hacer una consulta.</span>
        <Link
          href="/consulta"
          target="_blank"
          className="inline-flex items-center gap-1 font-medium text-blue-600 hover:text-blue-700 shrink-0"
        >
          Formulario público /consulta <ExternalLink size={12} />
        </Link>
      </div>
    );
  }

  const noches = startDate && endDate ? getNights(startDate, endDate) : 0;
  const personas = adultos + ninos;
  const tarifaVal = parseFloat(tarifaUsd) || 0;
  const precioUsd = noches > 0 && personas > 0 && tarifaVal > 0 ? personas * tarifaVal * noches : 0;
  const senaUsd = precioUsd / 2;

  const fmtUsd = (n: number) =>
    Number.isInteger(n) ? `USD ${n}` : `USD ${n.toFixed(2)}`;

  const solapadas = startDate && endDate
    ? reservas.filter((r) => r.fecha_inicio < endDate && r.fecha_fin > startDate)
    : [];

  const handleCopiar = async () => {
    if (!startDate || !endDate || noches <= 0) return;
    const lines = [
      '🏡 La Casona de Río Grande',
      `📅 ${formatDate(startDate)} → ${formatDate(endDate)} (${noches} ${noches === 1 ? 'noche' : 'noches'})`,
      `👥 ${personas} ${personas === 1 ? 'persona' : 'personas'} (${adultos} ${adultos === 1 ? 'adulto' : 'adultos'}${ninos > 0 ? `, ${ninos} ${ninos === 1 ? 'niño' : 'niños'}` : ''})`,
      `💵 Total estimado: ${fmtUsd(precioUsd)} · Seña 50%: ${fmtUsd(senaUsd)}`,
    ];
    if (cotizacion && precioUsd > 0) {
      lines.push(`🇦🇷 Aprox. ${formatARS(Math.round(precioUsd * cotizacion))} (cotiz. $${cotizacion.toLocaleString('es-AR')}/USD)`);
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmitConsulta = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!startDate || !endDate || noches <= 0) {
      setError('Seleccioná ingreso y salida en el calendario.');
      return;
    }
    if (!nombre.trim()) {
      setError('Ingresá un nombre para registrar la consulta.');
      return;
    }

    setGuardando(true);
    try {
      await enviarConsulta({
        nombre: nombre.trim(),
        adultos,
        ninos,
        fecha_inicio: startDate,
        fecha_fin: endDate,
        llegada_tarde: llegadaTarde,
        notas: notas.trim() || null,
        estado: 'pendiente',
      });
      setConsultaOk(true);
      setMostrarConsulta(false);
      setNombre('');
      setLlegadaTarde(false);
      setNotas('');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la consulta.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="card p-4 border-indigo-200 bg-indigo-50/40 space-y-4">
      {/* Encabezado */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <DollarSign size={16} className="text-indigo-600" />
          <h3 className="font-semibold text-slate-800 text-sm">Cotización y consulta</h3>
        </div>
        <button
          type="button"
          onClick={onClear}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700"
        >
          <X size={13} /> Limpiar fechas
        </button>
      </div>

      {/* Fechas seleccionadas */}
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
          <p className="text-slate-400 font-medium">Ingreso</p>
          <p className="font-semibold text-slate-800 mt-0.5">{formatDate(startDate)}</p>
        </div>
        <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
          <p className="text-slate-400 font-medium">Salida</p>
          <p className={`font-semibold mt-0.5 ${endDate ? 'text-slate-800' : 'text-indigo-600 italic'}`}>
            {endDate ? formatDate(endDate) : 'Tocá salida…'}
          </p>
        </div>
        <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
          <p className="text-slate-400 font-medium">Estadía</p>
          <p className="font-semibold text-slate-800 mt-0.5">
            {noches > 0 ? `${noches} ${noches === 1 ? 'noche' : 'noches'}` : '—'}
          </p>
        </div>
      </div>

      {/* Aviso de superposición */}
      {solapadas.length > 0 && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800 flex items-start gap-2">
          <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />
          <span>
            Se superpone con reserva{solapadas.length > 1 ? 's' : ''} confirmada{solapadas.length > 1 ? 's' : ''}:{' '}
            <strong>
              {solapadas.map((r) => `${r.huesped} (${formatDate(r.fecha_inicio)} → ${formatDate(r.fecha_fin)})`).join(', ')}
            </strong>
          </span>
        </div>
      )}

      {/* Personas + Tarifa */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-3">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Users size={14} className="text-indigo-600" />
            Cantidad de personas: {personas}
          </span>
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <span>Tarifa/pers.:</span>
            <span className="font-semibold text-slate-600">USD</span>
            <input
              type="number"
              min="0"
              step="1"
              value={tarifaUsd}
              onChange={(e) => setTarifaUsd(e.target.value)}
              className="w-14 rounded-md border border-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-800 text-right focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700">Adultos</span>
            <Counter value={adultos} onChange={setAdultos} min={1} />
          </div>
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-xs font-medium text-slate-700 block leading-tight">Niños</span>
              <span className="text-[10px] text-slate-400">&lt; 3 sin cargo</span>
            </div>
            <Counter value={ninos} onChange={setNinos} min={0} />
          </div>
        </div>
      </div>

      {/* Precio automático */}
      {noches > 0 && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-emerald-700">
                {personas} {personas === 1 ? 'persona' : 'personas'} × USD {tarifaVal} × {noches} {noches === 1 ? 'noche' : 'noches'}
              </p>
              <p className="text-xl font-bold text-emerald-800">{fmtUsd(precioUsd)}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-emerald-700 font-medium">Seña 50%: <strong>{fmtUsd(senaUsd)}</strong></p>
              {cotizacion && precioUsd > 0 && (
                <p className="text-xs text-emerald-700">
                  ≈ {formatARS(Math.round(precioUsd * cotizacion))} <span className="text-emerald-600">(cotiz. ${cotizacion.toLocaleString('es-AR')})</span>
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => { setMostrarConsulta((v) => !v); setConsultaOk(false); }}
              className="btn-primary text-xs px-3 py-1.5"
            >
              <MessageSquarePlus size={14} />
              {mostrarConsulta ? 'Ocultar consulta' : 'Hacer consulta'}
            </button>
            <button
              type="button"
              onClick={handleCopiar}
              className="btn-secondary text-xs px-3 py-1.5"
            >
              {copiado ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
              {copiado ? 'Copiado' : 'Copiar resumen'}
            </button>
            <Link
              href="/consulta"
              target="_blank"
              className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700"
            >
              Abrir /consulta <ExternalLink size={12} />
            </Link>
          </div>
        </div>
      )}

      {/* Confirmación de consulta guardada */}
      {consultaOk && (
        <div className="rounded-lg bg-emerald-100 border border-emerald-300 px-3 py-2.5 text-xs text-emerald-900 flex items-center justify-between gap-2">
          <span>✓ Consulta registrada correctamente.</span>
          <Link href="/consultas" className="font-semibold underline shrink-0">
            Ver en Consultas →
          </Link>
        </div>
      )}

      {/* Formulario inline para registrar consulta */}
      {mostrarConsulta && noches > 0 && (
        <form onSubmit={handleSubmitConsulta} className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-3">
          <div>
            <label className="label text-xs">Nombre y apellido *</label>
            <input
              type="text"
              className="input"
              placeholder="Ej: María Pérez"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={llegadaTarde}
              onChange={(e) => setLlegadaTarde(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            Desea llegar la tardecita del día anterior
          </label>

          <div>
            <label className="label text-xs">Notas (opcional)</label>
            <textarea
              rows={2}
              className="input resize-none"
              placeholder="Teléfono, comentarios o detalles de la consulta…"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
            />
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMostrarConsulta(false)}
              className="btn-secondary text-xs px-3 py-1.5"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="btn-primary text-xs px-3 py-1.5"
            >
              {guardando ? 'Guardando…' : 'Guardar consulta'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

// ── Vista mensual ─────────────────────────────────────────────────────────────

function VisMes({
  year, month, reservas, todayStr,
  startDate, endDate, onSelectDay, onClearDates,
  onPrev, onNext,
}: {
  year: number; month: number; reservas: Reserva[]; todayStr: string;
  startDate: string | null; endDate: string | null;
  onSelectDay: (ds: string) => void; onClearDates: () => void;
  onPrev: () => void; onNext: () => void;
}) {
  const weeks = buildWeeks(year, month);
  const feriados = getFeriadosDelAnio(year);

  const monthStart = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const monthEnd   = `${year}-${String(month + 1).padStart(2, '0')}-${String(new Date(year, month + 1, 0).getDate()).padStart(2, '0')}`;
  const mesReservas = reservas
    .filter((r) => r.fecha_inicio <= monthEnd && r.fecha_fin >= monthStart)
    .sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio));
  const mesFeriados = Object.entries(feriados)
    .filter(([fecha]) => fecha >= monthStart && fecha <= monthEnd)
    .sort(([a], [b]) => a.localeCompare(b));

  return (
    <>
      <div className="card p-4">
        <div className="flex items-center justify-between mb-4">
          <button onClick={onPrev} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600">
            <ChevronLeft size={18} />
          </button>
          <h2 className="font-semibold text-slate-800">{MESES[month]} {year}</h2>
          <button onClick={onNext} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600">
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="grid grid-cols-7 mb-1">
          {DIAS_FULL.map((d) => (
            <div key={d} className="text-center text-[11px] font-medium text-slate-400 pb-1">{d}</div>
          ))}
        </div>

        <div>
          {weeks.map((week, wi) => {
            const spans = getSpans(week, reservas);
            return (
              <div key={wi}>
                <div className="grid grid-cols-7">
                  {week.map((day) => {
                    const ds = toStr(day);
                    const inMonth = day.getMonth() === month;
                    const isToday = ds === todayStr;
                    const nombreFeriado = inMonth ? feriados[ds] : undefined;
                    const isEndpoint = ds === startDate || ds === endDate;
                    const isInRange = Boolean(startDate && endDate && ds > startDate && ds < endDate);
                    return (
                      <button
                        key={ds}
                        type="button"
                        onClick={() => onSelectDay(ds)}
                        className="h-8 flex flex-col items-center justify-center cursor-pointer"
                        title={nombreFeriado ? `${nombreFeriado} · Tocá para seleccionar fecha` : 'Tocá para seleccionar fecha'}
                      >
                        <span className={`w-7 h-7 flex items-center justify-center rounded-full text-xs font-medium transition-colors
                          ${isEndpoint ? `bg-indigo-600 text-white font-bold ${nombreFeriado ? 'ring-2 ring-red-400' : ''}` :
                            isInRange ? `bg-indigo-100 text-indigo-800 font-semibold ${nombreFeriado ? 'ring-1 ring-red-400' : ''}` :
                            isToday ? `bg-blue-600 text-white ${nombreFeriado ? 'ring-2 ring-red-400' : ''}` :
                            nombreFeriado ? 'text-red-600 font-bold hover:bg-red-50' :
                            inMonth ? 'text-slate-800 hover:bg-indigo-50' : 'text-slate-300 hover:bg-slate-50'}`}>
                          {day.getDate()}
                        </span>
                        {nombreFeriado && !isToday && !isEndpoint && (
                          <span className="w-1 h-1 rounded-full bg-red-400 -mt-0.5" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="relative h-6 mb-1">
                  {spans.map(({ r, startCol, endCol, showName, roundL, roundR }) => {
                    const st = getEstilo(r);
                    return (
                      <Link
                        key={r.id}
                        href={`/reservas?id=${r.id}`}
                        title={`${r.huesped} · ${formatDate(r.fecha_inicio)} → ${formatDate(r.fecha_fin)}`}
                        className={`absolute top-0.5 bottom-0.5 flex items-center px-2 overflow-hidden
                          ${st.bar}
                          ${roundL ? 'rounded-l-md' : ''}
                          ${roundR ? 'rounded-r-md' : ''}`}
                        style={{
                          left:  `${(startCol / 7) * 100}%`,
                          right: `${((6 - endCol) / 7) * 100}%`,
                        }}
                      >
                        {showName && (
                          <span className="text-[10px] font-semibold truncate leading-none">
                            {r.huesped.split(' ')[0]}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <CotizadorPanel
        startDate={startDate}
        endDate={endDate}
        reservas={reservas}
        todayStr={todayStr}
        onClear={onClearDates}
      />

      {mesFeriados.length > 0 && (
        <div className="card p-4">
          <h3 className="font-semibold text-slate-700 text-sm mb-3">Feriados de {MESES[month]}</h3>
          <div className="space-y-1.5">
            {mesFeriados.map(([fecha, nombre]) => {
              const [, , dd] = fecha.split('-');
              const dow = DIAS_SEMANA[new Date(`${fecha}T12:00:00Z`).getUTCDay()];
              return (
                <div key={fecha} className="flex items-center gap-3 text-sm">
                  <span className="px-2 h-7 flex items-center justify-center rounded-full bg-red-50 text-red-600 font-bold text-xs shrink-0">
                    {dow} {parseInt(dd)}
                  </span>
                  <span className="text-slate-700">{nombre}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {mesReservas.length > 0 ? (
        <div className="card p-5">
          <h3 className="font-semibold text-slate-800 mb-4">
            Reservas de {MESES[month]} ({mesReservas.length})
          </h3>
          <div className="divide-y divide-slate-50">
            {mesReservas.map((r) => {
              const st = getEstilo(r);
              return (
                <div key={r.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${st.dot}`} />
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 text-sm truncate">{r.huesped}</p>
                      <p className="text-xs text-slate-500">
                        {formatDate(r.fecha_inicio)} → {formatDate(r.fecha_fin)}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {r.plataforma === 'airbnb' ? 'Airbnb' : 'Particular'}
                        {' · '}{r.adultos} adulto{r.adultos !== 1 ? 's' : ''}
                        {r.ninos > 0 ? ` · ${r.ninos} niño${r.ninos !== 1 ? 's' : ''}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="font-bold text-slate-800 text-sm">{formatARS(r.monto)}</p>
                    {!r.saldo_pagado && (r.saldo_pendiente ?? 0) > 0 ? (
                      <span className="text-[10px] font-medium text-amber-600">
                        Saldo {formatARS(r.saldo_pendiente ?? 0)}
                      </span>
                    ) : (
                      <span className="text-[10px] font-medium text-emerald-600">Cobrado</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <p className="text-center text-sm text-slate-400 py-6">
          No hay reservas en {MESES[month]} {year}
        </p>
      )}
    </>
  );
}

// ── Mini-mes para vista anual ─────────────────────────────────────────────────

function MiniMes({
  year, month, reservas, todayStr, feriados,
  onSelect,
}: {
  year: number; month: number; reservas: Reserva[]; todayStr: string; feriados: Record<string, string>;
  onSelect: () => void;
}) {
  const weeks = buildWeeks(year, month);
  return (
    <div
      className="card p-3 cursor-pointer hover:shadow-md transition-shadow"
      onClick={onSelect}
    >
      <p className="text-xs font-semibold text-slate-700 mb-2 text-center">
        {MESES_CORTO[month]}
      </p>
      <div className="grid grid-cols-7 gap-y-px">
        {DIAS.map((d) => (
          <div key={d} className="text-center text-[9px] text-slate-300 pb-0.5">{d}</div>
        ))}
        {weeks.flat().map((day) => {
          const ds     = toStr(day);
          const inMonth = day.getMonth() === month;
          const isToday = ds === todayStr;
          const r       = inMonth ? reservaEnDia(ds, reservas) : null;
          const st      = r ? getEstilo(r) : null;
          const nombreFeriado = inMonth ? feriados[ds] : undefined;

          return (
            <div key={ds} className="flex items-center justify-center" style={{ height: 16 }} title={nombreFeriado}>
              <span className={`
                w-4 h-4 flex items-center justify-center rounded-full text-[8px] font-medium leading-none
                ${!inMonth   ? 'text-transparent' : ''}
                ${isToday    ? 'ring-1 ring-blue-500 text-blue-600 font-bold' : ''}
                ${st && !isToday ? `${st.mini} text-white ${nombreFeriado ? 'ring-1 ring-red-500' : ''}` : ''}
                ${inMonth && !st && !isToday && nombreFeriado ? 'text-red-600 font-bold' : ''}
                ${inMonth && !st && !isToday && !nombreFeriado ? 'text-slate-600' : ''}
              `}>
                {inMonth ? day.getDate() : ''}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Vista anual ───────────────────────────────────────────────────────────────

function VisAnio({
  year, reservas, todayStr,
  onPrev, onNext,
  onSelectMonth,
}: {
  year: number; reservas: Reserva[]; todayStr: string;
  onPrev: () => void; onNext: () => void;
  onSelectMonth: (m: number) => void;
}) {
  const feriados = getFeriadosDelAnio(year);
  const anioFeriados = Object.entries(feriados).sort(([a], [b]) => a.localeCompare(b));

  return (
    <>
      <div className="flex items-center justify-between">
        <button onClick={onPrev} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600">
          <ChevronLeft size={18} />
        </button>
        <h2 className="font-semibold text-slate-800 text-base">{year}</h2>
        <button onClick={onNext} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600">
          <ChevronRight size={18} />
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {Array.from({ length: 12 }, (_, m) => (
          <MiniMes
            key={m}
            year={year}
            month={m}
            reservas={reservas}
            todayStr={todayStr}
            feriados={feriados}
            onSelect={() => onSelectMonth(m)}
          />
        ))}
      </div>

      <p className="text-xs text-slate-400 text-center">
        Tocá un mes para ver el detalle
      </p>

      {anioFeriados.length > 0 && (
        <div className="card p-4">
          <h3 className="font-semibold text-slate-700 text-sm mb-3">Feriados nacionales {year}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
            {anioFeriados.map(([fecha, nombre]) => {
              const [, mm, dd] = fecha.split('-');
              const dow = DIAS_SEMANA[new Date(`${fecha}T12:00:00Z`).getUTCDay()];
              return (
                <div key={fecha} className="flex items-center gap-2.5 text-xs">
                  <span className="px-2 py-1 rounded-full bg-red-50 text-red-600 font-bold shrink-0">
                    {dow} {parseInt(dd)} {MESES_CORTO[parseInt(mm) - 1]}
                  </span>
                  <span className="text-slate-700">{nombre}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

// ── Componente principal ──────────────────────────────────────────────────────

export default function CalendarioClient({ reservas }: { reservas: Reserva[] }) {
  const today = new Date();
  const [vista, setVista]  = useState<'mes' | 'anio'>('mes');
  const [year, setYear]    = useState(today.getFullYear());
  const [month, setMonth]  = useState(today.getMonth());
  const [startDate, setStartDate] = useState<string | null>(null);
  const [endDate, setEndDate] = useState<string | null>(null);
  const todayStr = toStr(today);

  const prevMes  = () => { if (month === 0) { setYear((y) => y - 1); setMonth(11); } else setMonth((m) => m - 1); };
  const nextMes  = () => { if (month === 11) { setYear((y) => y + 1); setMonth(0); } else setMonth((m) => m + 1); };
  const prevAnio = () => setYear((y) => y - 1);
  const nextAnio = () => setYear((y) => y + 1);

  const handleSelectMonth = (m: number) => {
    setMonth(m);
    setVista('mes');
  };

  const handleSelectDay = (ds: string) => {
    if (!startDate || (startDate && endDate)) {
      setStartDate(ds);
      setEndDate(null);
      return;
    }
    if (ds < startDate) {
      setStartDate(ds);
      setEndDate(null);
      return;
    }
    if (ds === startDate) {
      setStartDate(null);
      setEndDate(null);
      return;
    }
    setEndDate(ds);
  };

  const handleClearDates = () => {
    setStartDate(null);
    setEndDate(null);
  };

  return (
    <div className="space-y-5">
      {/* Header + toggle */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Calendario</h1>
          <p className="text-sm text-slate-500">Vista de reservas · Tocá fechas para cotizar o consultar</p>
        </div>

        <div className="flex rounded-lg border border-slate-200 overflow-hidden flex-shrink-0 mt-0.5">
          <button
            onClick={() => setVista('mes')}
            className={`px-3 py-1.5 text-sm font-medium transition-colors
              ${vista === 'mes' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            Mes
          </button>
          <button
            onClick={() => setVista('anio')}
            className={`px-3 py-1.5 text-sm font-medium transition-colors border-l border-slate-200
              ${vista === 'anio' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            Año
          </button>
        </div>
      </div>

      {/* Leyenda */}
      <div className="flex flex-wrap gap-4 text-xs text-slate-600">
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block" />Hospedado</span>
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-amber-400 inline-block" />Saldo pendiente</span>
        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-indigo-600 inline-block" />Seleccionado</span>
        <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-red-400 inline-block" />Feriado nacional</span>
      </div>

      {vista === 'mes' ? (
        <VisMes
          year={year}
          month={month}
          reservas={reservas}
          todayStr={todayStr}
          startDate={startDate}
          endDate={endDate}
          onSelectDay={handleSelectDay}
          onClearDates={handleClearDates}
          onPrev={prevMes}
          onNext={nextMes}
        />
      ) : (
        <VisAnio
          year={year}
          reservas={reservas}
          todayStr={todayStr}
          onPrev={prevAnio}
          onNext={nextAnio}
          onSelectMonth={handleSelectMonth}
        />
      )}
    </div>
  );
}
