// «Miguel Ángel» + «De la Cruz Rojas» -> primerNombre «Miguel», primerApellido «De la Cruz».
// EN: «Miguel Ángel» + «De la Cruz Rojas» -> first name «Miguel», first last name «De la Cruz».
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'da', 'di', 'van', 'von']);

const primerNombre = n => String(n || '').trim().split(/\s+/)[0] || '';

function primerApellido(a) {
  const salida = [];
  for (const w of String(a || '').trim().split(/\s+/).filter(Boolean)) {
    salida.push(w);
    // Los apellidos compuestos con partícula cuentan como uno. | EN: Compound last names with a particle count as one.
    if (!PARTICULAS.has(w.toLowerCase())) break;
  }
  return salida.join(' ');
}

// Lo que la pantalla necesita para saludar y mostrar al usuario.
// EN: What the screen needs to greet and show the user.
function perfil(u) {
  const pn = primerNombre(u.nombre), pa = primerApellido(u.apellidos);
  return {
    id: u.id, email: u.email, rol: u.rol, rolNombre: u.rolNombre || u.rol, externo: !!u.externo, nombre: u.nombre, apellidos: u.apellidos,
    permisos: u.permisos || [], debeCambiarClave: !!u.debeCambiarClave,
    telefono: u.telefono || '', fotoUrl: u.foto_url ? u.foto_url : (u.fotoId ?? u.foto_id) ? `/api/archivos/${u.fotoId ?? u.foto_id}` : null,
    tipoDoc: u.tipo_doc || '', numeroDoc: u.numero_doc || '', cargo: u.cargo || '', ciudad: u.ciudad || '', direccion: u.direccion || '',
    primerNombre: pn, primerApellido: pa, nombreCorto: [pn, pa].filter(Boolean).join(' ') || u.email,
  };
}
module.exports = { primerNombre, primerApellido, perfil };
