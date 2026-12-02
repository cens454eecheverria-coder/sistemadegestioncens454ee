"use client";

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { buildBoletinRows } from '@/lib/calificacionesHelper';
import { BookOpen, User, Calendar, CheckCircle2, Clock, Award, AlertCircle, Filter, Globe, MapPin } from 'lucide-react';

export default function StudentPortalPage() {
  const router = useRouter();
  const { user, role, cicloLectivo, loading: authLoading } = useAuth();

  const isStaff = !!user && (role === 'admin' || role === 'preceptor' || role === 'profesor');

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
    }
  }, [user, authLoading, router]);

  const [cursos, setCursos] = useState([]);
  const [selectedCursoId, setSelectedCursoId] = useState('todos');
  const [allEstudiantes, setAllEstudiantes] = useState([]);
  const [filteredEstudiantesSelect, setFilteredEstudiantesSelect] = useState([]);
  const [selectedEstudianteId, setSelectedEstudianteId] = useState('');

  const [estudianteInfo, setEstudianteInfo] = useState(null);
  const [calificaciones, setCalificaciones] = useState([]);
  const [cuatrimestreFilter, setCuatrimestreFilter] = useState('ALL');
  const [asistenciaSummary, setAsistenciaSummary] = useState({ ausentes: 0, presentes: 0, total: 0 });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading || !user) return;
    if (isStaff) {
      loadCursosYEstudiantes();
    } else if (user?.id || user?.dni) {
      loadStudentByUser(user);
    }
  }, [user, cicloLectivo, isStaff, authLoading]);

  async function loadCursosYEstudiantes() {
    setLoading(true);
    try {
      const [{ data: cData }, { data: eData }] = await Promise.all([
        supabase.from('cursos').select('*').order('anio'),
        supabase.from('estudiantes').select('*').order('apellido')
      ]);
      setCursos(cData || []);
      setAllEstudiantes(eData || []);
      setFilteredEstudiantesSelect(eData || []);

      if (eData && eData.length > 0) {
        const firstEst = eData[0];
        setSelectedEstudianteId(firstEst.id);
        await loadStudentDetails(firstEst);
      } else {
        setLoading(false);
      }
    } catch (e) {
      console.error(e);
      setLoading(false);
    }
  }

  const handleCursoChange = (cursoId) => {
    setSelectedCursoId(cursoId);
    let list = allEstudiantes;
    if (cursoId !== 'todos') {
      list = allEstudiantes.filter(e => e.curso_id === cursoId);
    }
    setFilteredEstudiantesSelect(list);

    if (list.length > 0) {
      const targetEst = list[0];
      setSelectedEstudianteId(targetEst.id);
      loadStudentDetails(targetEst);
    } else {
      setSelectedEstudianteId('');
      setEstudianteInfo(null);
      setCalificaciones([]);
      setAsistenciaSummary({ ausentes: 0, presentes: 0, total: 0 });
    }
  };

  const handleEstudianteSelect = (estId) => {
    setSelectedEstudianteId(estId);
    const targetEst = allEstudiantes.find(e => e.id === estId);
    if (targetEst) {
      loadStudentDetails(targetEst);
    }
  };

  async function loadStudentByUser(authUser) {
    setLoading(true);
    try {
      let estData = null;
      if (authUser?.id) {
        const { data } = await supabase
          .from('estudiantes')
          .select('*')
          .eq('id', authUser.id)
          .maybeSingle();
        estData = data;
      }
      if (!estData && authUser?.dni) {
        const { data } = await supabase
          .from('estudiantes')
          .select('*')
          .eq('dni', authUser.dni)
          .maybeSingle();
        estData = data;
      }

      const currentEst = estData || {
        id: authUser.id,
        dni: authUser.dni,
        curso_id: authUser.curso_id || null,
        nombre: authUser.nombre?.split(', ')[1] || authUser.nombre || 'Estudiante',
        apellido: authUser.nombre?.split(', ')[0] || '',
        email: authUser.email || '',
        nacionalidad: authUser.nacionalidad || 'Argentina',
        lugar_nacimiento: authUser.lugar_nacimiento || authUser.ciudad_nacimiento || null,
      };

      await loadStudentDetails(currentEst);
    } catch (e) {
      console.error(e);
      setLoading(false);
    }
  }

  async function loadStudentDetails(studentObj) {
    setLoading(true);
    try {
      setEstudianteInfo(studentObj);

      let cursoId = studentObj.curso_id || null;
      if (!cursoId && studentObj.id) {
        const { data: acData } = await supabase
          .from('alumnos_cursos')
          .select('curso_id')
          .eq('estudiante_id', studentObj.id)
          .maybeSingle();
        if (acData?.curso_id) cursoId = acData.curso_id;
      }

      // 1. Materias del curso, Calificaciones y Asistencias reales desde Supabase en paralelo
      const [matRes, { data: calData }, { data: asisData }] = await Promise.all([
        cursoId
          ? supabase
              .from('materias')
              .select('id, nombre, curso_id')
              .eq('curso_id', cursoId)
          : Promise.resolve({ data: [] }),
        supabase
          .from('calificaciones')
          .select('*, materias(nombre)')
          .eq('estudiante_id', studentObj.id),
        supabase
          .from('asistencias')
          .select('estado')
          .eq('estudiante_id', studentObj.id)
      ]);

      const rows = buildBoletinRows(matRes?.data || [], calData || []);
      setCalificaciones(rows);

      // 2. Resumen de Asistencia
      if (asisData && asisData.length > 0) {
        let pres = 0;
        let aus = 0;
        asisData.forEach((a) => {
          if (a.estado === 'P' || a.estado === 'presente') pres += 1;
          if (a.estado === 'A' || a.estado === 'ausente') aus += 1;
          if (a.estado === 'J' || a.estado === 'justificado') pres += 1;
        });
        setAsistenciaSummary({ presentes: pres, ausentes: aus, total: pres + aus });
      } else {
        setAsistenciaSummary({ presentes: 0, ausentes: 0, total: 0 });
      }
    } catch (e) {
      console.error("Error al cargar detalles de boletín:", e);
    } finally {
      setLoading(false);
    }
  }

  if (authLoading || !user) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3">
        <div className="w-10 h-10 border-4 border-[#006384] border-t-transparent rounded-full animate-spin"></div>
        <p className="text-xs font-semibold text-gray-500">
          {authLoading ? "Cargando boletín..." : "Redirigiendo al inicio de sesión..."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Selector para Administrador / Preceptor / Docente */}
      {isStaff && (
        <div className="card p-5 bg-white rounded-2xl border border-gray-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="w-full sm:w-1/2">
            <label className="block text-xs font-bold text-gray-700 mb-1 flex items-center gap-1">
              <Filter className="w-3.5 h-3.5 text-[#006384]" /> 1. Filtrar por Curso / División:
            </label>
            <select
              value={selectedCursoId}
              onChange={(e) => handleCursoChange(e.target.value)}
              className="field-soft font-bold text-xs border-2 border-blue-500"
            >
              <option value="todos">-- Todos los Cursos --</option>
              {cursos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.anio}° "{c.division}" - {c.orientacion} ({c.turno})
                </option>
              ))}
            </select>
          </div>

          <div className="w-full sm:w-1/2">
            <label className="block text-xs font-bold text-gray-700 mb-1 flex items-center gap-1">
              <User className="w-3.5 h-3.5 text-emerald-600" /> 2. Seleccionar Estudiante (Nómina):
            </label>
            <select
              value={selectedEstudianteId}
              onChange={(e) => handleEstudianteSelect(e.target.value)}
              className="field-soft font-bold text-xs border-2 border-emerald-500"
            >
              {filteredEstudiantesSelect.length === 0 ? (
                <option value="">-- No hay estudiantes en este curso --</option>
              ) : (
                filteredEstudiantesSelect.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.apellido}, {e.nombre} (DNI: {e.dni})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      )}

      {/* Header Boletín */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 bg-gradient-to-r from-[#0D2A3E] via-[#08334d] to-[#006384] text-white p-6 rounded-2xl shadow-md border border-white/10">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-[#F5C442] text-[#0D2A3E] flex items-center justify-center font-bold text-xl font-heading shadow-md shrink-0">
            {estudianteInfo?.nombre?.charAt(0) || 'E'}
          </div>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold font-heading text-white tracking-tight">
              {estudianteInfo?.apellido ? estudianteInfo.apellido + ", " + estudianteInfo.nombre : (estudianteInfo?.nombre || 'Seleccione un estudiante')}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#F5C442] bg-[#F5C442]/10 px-2.5 py-0.5 rounded-full border border-[#F5C442]/30">
                DNI: {estudianteInfo?.dni || '-'}
              </span>
              <span className="inline-flex items-center gap-1.5 bg-white/10 text-white/90 px-2.5 py-0.5 rounded-full border border-white/15">
                <Globe className="w-3.5 h-3.5 text-[#F5C442]" />
                <span className="text-white/70">Nacionalidad:</span>
                <span className="font-bold text-white">{estudianteInfo?.nacionalidad || 'Argentina'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 bg-white/10 text-white/90 px-2.5 py-0.5 rounded-full border border-white/15">
                <MapPin className="w-3.5 h-3.5 text-[#F5C442]" />
                <span className="text-white/70">Lugar de Nac.:</span>
                <span className="font-bold text-white">{estudianteInfo?.lugar_nacimiento || estudianteInfo?.ciudad_nacimiento || 'No registrado'}</span>
              </span>
              <span className="text-white/60 text-[11px] font-medium hidden lg:inline">
                • CENS Nº 454 Esteban Echeverría
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white/10 px-4 py-2 rounded-xl backdrop-blur-sm border border-white/20 text-xs font-semibold self-start md:self-auto shrink-0 text-center">
          <span className="block text-[10px] text-white/60 uppercase tracking-wider">Período</span>
          Ciclo Lectivo {cicloLectivo}
        </div>
      </div>

      {/* Resumen Inasistencias */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
        <div className="card p-5 bg-white border-l-4 border-l-emerald-500 shadow-xs">
          <p className="text-xs font-bold text-gray-500 uppercase">Días Presente</p>
          <h3 className="text-2xl font-extrabold font-heading text-emerald-700 mt-1">
            {asistenciaSummary.presentes} Días
          </h3>
        </div>
        <div className="card p-5 bg-white border-l-4 border-l-red-500 shadow-xs">
          <p className="text-xs font-bold text-gray-500 uppercase">Inasistencias Acumuladas</p>
          <h3 className="text-2xl font-extrabold font-heading text-red-600 mt-1">
            {asistenciaSummary.ausentes} Faltas
          </h3>
        </div>
        <div className="card p-5 bg-white border-l-4 border-l-[#006384] shadow-xs">
          <p className="text-xs font-bold text-gray-500 uppercase">Porcentaje Presencia</p>
          <h3 className="text-2xl font-extrabold font-heading text-[#006384] mt-1">
            {asistenciaSummary.total > 0
              ? Math.round((asistenciaSummary.presentes / asistenciaSummary.total) * 100)
              : 100}
            %
          </h3>
        </div>
      </div>

      {/* Boletín de Calificaciones */}
      {(() => {
        const q1Count = calificaciones.filter((c) => c.cuatrimestre === 'Q1').length;
        const q2Count = calificaciones.filter((c) => c.cuatrimestre === 'Q2').length;
        const filteredCalificaciones = calificaciones.filter((c) => {
          if (cuatrimestreFilter === 'Q1') return c.cuatrimestre === 'Q1';
          if (cuatrimestreFilter === 'Q2') return c.cuatrimestre === 'Q2';
          return true;
        });

        const renderValoracionBadge = (val) => {
          if (!val) return <span className="text-gray-300 font-mono">-</span>;
          const style =
            val === 'TEA'
              ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
              : val === 'TEP'
                ? 'bg-amber-100 text-amber-800 border-amber-200'
                : 'bg-red-100 text-red-800 border-red-200';
          return (
            <span className={`inline-block px-2 py-0.5 rounded-md font-bold text-[11px] border ${style}`}>
              {val}
            </span>
          );
        };

        const renderEstadoBadge = (estado) => {
          if (estado === 'Aprobada') {
            return (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                Aprobada
              </span>
            );
          }
          if (estado === 'Intensificación') {
            return (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                Intensificación
              </span>
            );
          }
          return (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-medium bg-gray-100 text-gray-500 border border-gray-200">
              En Cursada
            </span>
          );
        };

        const renderTramoBadge = (c) => {
          const style =
            c.cuatrimestre === 'Q1'
              ? 'bg-blue-50 text-blue-800 border-blue-200'
              : c.cuatrimestre === 'Q2'
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-purple-50 text-purple-800 border-purple-200';
          return (
            <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap ${style}`}>
              {c.tramoLabel}
            </span>
          );
        };

        const renderNotaFinal = (notaFinal) => {
          if (notaFinal === null || notaFinal === undefined) {
            return <span className="text-gray-300 font-semibold">-</span>;
          }
          const style =
            notaFinal >= 7
              ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
              : 'text-red-700 bg-red-50 border-red-200';
          return (
            <span className={`inline-block px-2.5 py-0.5 rounded-lg font-extrabold text-sm border ${style}`}>
              {notaFinal}
            </span>
          );
        };

        return (
          <div className="card overflow-hidden bg-white shadow-xs rounded-2xl border border-gray-200">
            <div className="card-header p-4 px-5 sm:px-6 bg-[#0D2A3E] text-white flex flex-wrap items-center justify-between gap-2">
              <span className="font-heading text-xs font-bold tracking-wide flex items-center gap-2">
                <Award className="w-5 h-5 text-[#F5C442]" />
                Boletín Digital de Calificaciones
              </span>
              <span className="text-[11px] font-bold bg-blue-900/60 text-blue-200 px-3 py-1 rounded-full border border-blue-700">
                Ciclo Lectivo {cicloLectivo}
              </span>
            </div>

            {!loading && calificaciones.length > 0 && (q1Count > 0 || q2Count > 0) && (
              <div className="px-4 sm:px-6 py-3 bg-[#F8FAFC] border-b border-gray-200 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCuatrimestreFilter('ALL')}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                    cuatrimestreFilter === 'ALL'
                      ? 'bg-[#006384] text-white border-[#006384]'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  Todas ({calificaciones.length})
                </button>
                {q1Count > 0 && (
                  <button
                    type="button"
                    onClick={() => setCuatrimestreFilter('Q1')}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                      cuatrimestreFilter === 'Q1'
                        ? 'bg-[#006384] text-white border-[#006384]'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    1° Cuatrimestre ({q1Count})
                  </button>
                )}
                {q2Count > 0 && (
                  <button
                    type="button"
                    onClick={() => setCuatrimestreFilter('Q2')}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                      cuatrimestreFilter === 'Q2'
                        ? 'bg-[#006384] text-white border-[#006384]'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    2° Cuatrimestre ({q2Count})
                  </button>
                )}
              </div>
            )}

            {loading ? (
              <div className="text-center py-10 text-xs text-gray-500 font-semibold">
                Cargando boletín del estudiante...
              </div>
            ) : filteredCalificaciones.length === 0 ? (
              <div className="text-center py-10 px-4 text-gray-400 font-bold space-y-2">
                <AlertCircle className="w-8 h-8 text-amber-500 mx-auto mb-1" />
                <p className="text-xs">No se registran calificaciones cargadas para este ciclo lectivo.</p>
                <p className="text-[11px] text-gray-400 font-normal">
                  A medida que los profesores carguen las notas en el sistema, aparecerán en este reporte.
                </p>
              </div>
            ) : (
              <>
                {/* Vista Móvil (sin scroll horizontal) */}
                <div className="sm:hidden divide-y divide-gray-100 bg-white">
                  {filteredCalificaciones.map((c) => (
                    <div key={c.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1">
                          <h4 className="text-xs font-bold text-[#0D2A3E] leading-snug">
                            {c.materia_nombre}
                          </h4>
                          {renderTramoBadge(c)}
                        </div>
                        <div className="shrink-0">{renderEstadoBadge(c.estado)}</div>
                      </div>

                      <div className="grid grid-cols-4 gap-2 bg-[#F8FAFC] rounded-xl p-2.5 border border-gray-100 text-center">
                        <div>
                          <span className="block text-[9px] font-bold uppercase text-gray-400 mb-1">
                            Valoración
                          </span>
                          {renderValoracionBadge(c.valoracion)}
                        </div>
                        <div>
                          <span className="block text-[9px] font-bold uppercase text-gray-400 mb-1">
                            Cursada
                          </span>
                          <span className="text-xs font-bold text-gray-800">
                            {c.nota !== null ? c.nota : '-'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[9px] font-bold uppercase text-gray-400 mb-1">
                            Intensif.
                          </span>
                          <span className="text-xs font-bold text-amber-700">
                            {c.nota_rie !== null ? c.nota_rie : '-'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[9px] font-bold uppercase text-gray-400 mb-1">
                            Final
                          </span>
                          {renderNotaFinal(c.nota_final)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Vista Escritorio */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#EEF5FA] text-[#0D2A3E] font-bold border-b border-gray-200">
                      <tr>
                        <th className="py-3.5 px-4">Asignatura</th>
                        <th className="py-3.5 px-3 text-center">Tramo</th>
                        <th className="py-3.5 px-3 text-center">Valoración</th>
                        <th className="py-3.5 px-3 text-center">Cursada</th>
                        <th className="py-3.5 px-3 text-center">Intensificación</th>
                        <th className="py-3.5 px-3 text-center">Calificación Final</th>
                        <th className="py-3.5 px-4 text-center">Estado Cursada</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 bg-white">
                      {filteredCalificaciones.map((c) => (
                        <tr key={c.id} className="hover:bg-[#F4FAFF] transition-colors">
                          <td className="py-3.5 px-4 font-bold text-[#0D2A3E]">
                            {c.materia_nombre}
                          </td>
                          <td className="py-3.5 px-3 text-center">
                            {renderTramoBadge(c)}
                          </td>
                          <td className="py-3.5 px-3 text-center">
                            {renderValoracionBadge(c.valoracion)}
                          </td>
                          <td className="py-3.5 px-3 text-center font-bold text-gray-700">
                            {c.nota !== null ? c.nota : '-'}
                          </td>
                          <td className="py-3.5 px-3 text-center font-bold text-amber-700">
                            {c.nota_rie !== null ? c.nota_rie : '-'}
                          </td>
                          <td className="py-3.5 px-3 text-center">
                            {renderNotaFinal(c.nota_final)}
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            {renderEstadoBadge(c.estado)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        );
      })()}
    </div>
  );
}
