/**
 * Normalizes CENS 454 modular grades stored in Supabase `calificaciones`.
 *
 * Admin and teacher graders (`app/docentes/page.jsx`) persist:
 *   - `evaluacion_nombre`: 'TEA' | 'TEP' | 'TED' (Valoración)
 *   - `nota`: numeric grade for cursada (1-10)
 *   - `nota_rie`: numeric grade for intensificación / RIE (1-10)
 *   - `nota_final`: final numeric grade (1-10)
 *
 * Legacy columns (`nota_q1`, `nota_q2`, `valoracion`, `intensificacion`) are
 * still accepted as fallbacks for backwards compatibility.
 */

export function getMateriaCuatrimestre(materia) {
  if (!materia) return 'ANUAL';
  const raw = materia.cuatrimestre;
  if (raw === 'Q1' || raw === 1 || raw === '1') return 'Q1';
  if (raw === 'Q2' || raw === 2 || raw === '2') return 'Q2';

  const lower = String(materia.nombre || '').toLowerCase();
  if (
    lower.includes('1° cuatr') ||
    lower.includes('1º cuatr') ||
    lower.includes('1er cuatr') ||
    lower.includes('(1°') ||
    lower.includes('(1º') ||
    lower.includes('q1')
  ) {
    return 'Q1';
  }
  if (
    lower.includes('2° cuatr') ||
    lower.includes('2º cuatr') ||
    lower.includes('2do cuatr') ||
    lower.includes('(2°') ||
    lower.includes('(2º') ||
    lower.includes('q2')
  ) {
    return 'Q2';
  }
  return 'ANUAL';
}

export function getTramoLabel(cuatrimestre) {
  if (cuatrimestre === 'Q1') return '1° Cuatr.';
  if (cuatrimestre === 'Q2') return '2° Cuatr.';
  return 'Anual';
}

function toNumericOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isNaN(num) ? null : num;
}

export function normalizeCalificacion(entry) {
  const row = entry || {};
  const valoracionRaw = row.evaluacion_nombre || row.valoracion || '';
  const valoracion = String(valoracionRaw).trim().toUpperCase() || null;

  const notaQ1 = toNumericOrNull(row.nota_q1);
  const notaQ2 = toNumericOrNull(row.nota_q2);
  const notaDirecta = toNumericOrNull(row.nota);
  const nota = notaDirecta !== null ? notaDirecta : (notaQ1 !== null ? notaQ1 : notaQ2);

  const notaRie = toNumericOrNull(row.nota_rie !== undefined ? row.nota_rie : row.intensificacion);

  let notaFinal = toNumericOrNull(row.nota_final);
  if (notaFinal === null) {
    if (notaDirecta !== null) {
      notaFinal = notaDirecta;
    } else if (notaQ1 !== null && notaQ2 !== null) {
      notaFinal = Math.round((notaQ1 + notaQ2) / 2);
    } else if (notaQ1 !== null) {
      notaFinal = notaQ1;
    } else if (notaQ2 !== null) {
      notaFinal = notaQ2;
    }
  }

  let estado = 'En Cursada';
  if (notaFinal !== null) {
    estado = notaFinal >= 7 ? 'Aprobada' : 'Intensificación';
  } else if (valoracion) {
    estado = valoracion === 'TEA' ? 'Aprobada' : 'Intensificación';
  }

  const hasData =
    valoracion !== null ||
    nota !== null ||
    notaRie !== null ||
    notaFinal !== null;

  return {
    valoracion,
    nota,
    nota_rie: notaRie,
    nota_final: notaFinal,
    nota_q1: notaQ1,
    nota_q2: notaQ2,
    estado,
    hasData,
    created_at: row.created_at || null,
  };
}

export function buildBoletinRows(materiasList = [], calificacionesList = []) {
  const calByMateria = new Map();

  for (const cal of calificacionesList || []) {
    if (!cal || !cal.materia_id) continue;
    const prev = calByMateria.get(cal.materia_id);
    if (!prev) {
      calByMateria.set(cal.materia_id, cal);
      continue;
    }
    const prevTime = prev.created_at || '';
    const currTime = cal.created_at || '';
    if (currTime >= prevTime) {
      calByMateria.set(cal.materia_id, cal);
    }
  }

  const seenMateriaIds = new Set();
  const rows = [];

  for (const mat of materiasList || []) {
    if (!mat || !mat.id) continue;
    seenMateriaIds.add(mat.id);
    const entry = calByMateria.get(mat.id) || null;
    const norm = normalizeCalificacion(entry);
    const cuatrimestre = getMateriaCuatrimestre(mat);

    rows.push({
      id: entry?.id || mat.id,
      materia_id: mat.id,
      materia_nombre: mat.nombre || 'Materia',
      cuatrimestre,
      tramoLabel: getTramoLabel(cuatrimestre),
      ...norm,
    });
  }

  // Keep any extra grades whose materia wasn't in materiasList so no grade is ever hidden
  for (const [materiaId, entry] of calByMateria.entries()) {
    if (seenMateriaIds.has(materiaId)) continue;
    const nombre = entry.materias?.nombre || entry.materia_nombre || 'Materia';
    const cuatrimestre = getMateriaCuatrimestre({ nombre, cuatrimestre: entry.cuatrimestre });
    const norm = normalizeCalificacion(entry);

    rows.push({
      id: entry.id || materiaId,
      materia_id: materiaId,
      materia_nombre: nombre,
      cuatrimestre,
      tramoLabel: getTramoLabel(cuatrimestre),
      ...norm,
    });
  }

  const orderRank = { Q1: 0, Q2: 1, ANUAL: 2 };
  rows.sort((a, b) => {
    const rankDiff = (orderRank[a.cuatrimestre] ?? 2) - (orderRank[b.cuatrimestre] ?? 2);
    if (rankDiff !== 0) return rankDiff;
    return a.materia_nombre.localeCompare(b.materia_nombre, 'es', { sensitivity: 'base' });
  });

  return rows;
}
