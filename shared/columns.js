// Nombres de las columnas en la base (convención: prefijo de la tabla + abreviatura) y su nombre en la API.
// La API y las pantallas siguen usando los nombres descriptivos (precio_base, nombre...): db.js traduce cada fila al
// devolverla. Como cada columna lleva el prefijo de su tabla, ningún nombre se repite dentro de una base y la
// traducción no es ambigua.
const COLUMNAS = {
  identidad: {
    pregunta_seguridad: { id: 'PreSegId', texto: 'PreSegTex', activa: 'PreSegAct', creada_en: 'PreSegCreEn', creada_por: 'PreSegCrePor', actualizada_en: 'PreSegActEn', actualizada_por: 'PreSegActPor' },
    recuperacion_clave: { id: 'RecClaId', cuenta_id: 'RecClaCueId', huella: 'RecClaHue', preguntas: 'RecClaPre', creada_en: 'RecClaCreEn', vence_en: 'RecClaVenEn', usada_en: 'RecClaUsaEn', anulada_en: 'RecClaAnuEn', ip: 'RecClaIp', agente: 'RecClaAge' },
    solicitud_cuenta: { id: 'SolCueId', email: 'SolCueEma', nombre: 'SolCueNom', apellidos: 'SolCueApe', tipo_doc: 'SolCueTipDoc', numero_doc: 'SolCueNumDoc', telefono: 'SolCueTel',
      password_hash: 'SolCuePas', huella: 'SolCueHue', vence_en: 'SolCueVenEn', confirmada_en: 'SolCueConEn', estado: 'SolCueEst', respondida_por: 'SolCueResPor', respondida_en: 'SolCueResEn',
      rol: 'SolCueRolNom', cuenta_id: 'SolCueCueId', motivo: 'SolCueMot', ip: 'SolCueIp', agente: 'SolCueAge', creada_en: 'SolCueCreEn' },
    cuenta_pregunta: { id: 'CuePreId', cuenta_id: 'CuePreCueId', pregunta_id: 'CuePrePreId', respuesta_hash: 'CuePreHue', vigente: 'CuePreAct', creada_en: 'CuePreCreEn', retirada_en: 'CuePreDesEn', retirada_por: 'CuePreDesPor' },
    cuenta: { id: 'CueId', email: 'CueEma', password_hash: 'CuePas', rol: 'CueRolNom', activo: 'CueAct', creada_en: 'CueCreEn', ultimo_acceso: 'CueUltAcc', debe_cambiar_clave: 'CueDebCamCla', rol_desde: 'CueRolDes' },
    rol: { nombre: 'RolNom', descripcion: 'RolDes', etiqueta: 'RolEti', padre: 'RolPadNom', externo: 'RolExt', base: 'RolBas', activo: 'RolAct',
      creado_en: 'RolCreEn', creado_por: 'RolCrePor', actualizado_en: 'RolActEn', actualizado_por: 'RolActPor', exige_dos_pasos: 'RolExiDosPas' },
    // Verificación en dos pasos. | EN: Two-step verification.
    verificacion_dos_pasos: { id: 'VerDosId', cuenta_id: 'VerDosCueId', secreto: 'VerDosSec', creada_en: 'VerDosCreEn', activada_en: 'VerDosActEn', ultimo_paso: 'VerDosUltPas',
      retirada_en: 'VerDosRetEn', retirada_por: 'VerDosRetPor', motivo: 'VerDosRetMot' },
    codigo_respaldo: { id: 'CodResId', verificacion_id: 'CodResVerDosId', huella: 'CodResHue', creado_en: 'CodResCreEn', usado_en: 'CodResUsaEn', retirado_en: 'CodResRetEn' },
    desafio_ingreso: { id: 'DesIngId', cuenta_id: 'DesIngCueId', huella: 'DesIngHue', tipo: 'DesIngTip', creado_en: 'DesIngCreEn', vence_en: 'DesIngVenEn', intentos: 'DesIngInt',
      usado_en: 'DesIngUsaEn', anulado_en: 'DesIngAnuEn', ip: 'DesIngIp', agente: 'DesIngAge' },
    equipo_confianza: { id: 'EquConId', cuenta_id: 'EquConCueId', huella: 'EquConHue', creado_en: 'EquConCreEn', vence_en: 'EquConVenEn', retirado_en: 'EquConRetEn', ip: 'EquConIp', agente: 'EquConAge' },
    permiso: { codigo: 'PrmCod', descripcion: 'PrmDes', pantalla: 'PrmPan', clase: 'PrmCla', alcance: 'PrmAlc', orden: 'PrmOrd', grupo: 'PrmGrp', total: 'PrmTot', vigente: 'PrmAct' },
    rol_permiso: { rol: 'RolPrmRolNom', permiso: 'RolPrmPrmCod', activo: 'RolPrmAct', creado_en: 'RolPrmCreEn', creado_por: 'RolPrmCrePor', actualizado_en: 'RolPrmActEn', actualizado_por: 'RolPrmActPor' },
    solicitud_permiso: { id: 'SolPrmId', rol: 'SolPrmRolNom', permiso: 'SolPrmPrmCod', pedida_por: 'SolPrmCrePor', pedida_en: 'SolPrmCreEn', estado: 'SolPrmEst',
      respondida_por: 'SolPrmResPor', respondida_en: 'SolPrmResEn', motivo: 'SolPrmMot' },
    sesion: { id: 'SesId', cuenta_id: 'SesCueId', familia: 'SesFam', refresh_huella: 'SesRefHue', familia_inicio: 'SesFamIni', expira_en: 'SesExpEn', rotada_en: 'SesRotEn', revocada: 'SesRev', ip: 'SesIp', agente: 'SesAge', creada_en: 'SesCreEn', ultima_actividad: 'SesUltAct' },
    servidor_correo: { servidor: 'SerCorHos', puerto: 'SerCorPue', usuario: 'SerCorUsu', clave_cifrada: 'SerCorCla', remitente: 'SerCorRem',
      actualizado_en: 'SerCorActEn', actualizado_por: 'SerCorActPor' },
    evento_seguridad: { id: 'BitSegId', cuenta_id: 'BitSegCueId', email_intentado: 'BitSegEmaInt', tipo: 'BitSegTip', ip: 'BitSegIp', agente: 'BitSegAge', creado_en: 'BitSegCreEn', actor_id: 'BitSegActCueId', detalle: 'BitSegDet' },
  },
  negocio: {
    perfil: { cuenta_id: 'PerCueId', nombre: 'PerNom', apellidos: 'PerApe', creado_en: 'PerCreEn', telefono: 'PerTel', foto_id: 'PerFotId', tipo_doc: 'PerTipDoc', numero_doc: 'PerNumDoc', cargo: 'PerCar', ciudad: 'PerCiu', direccion: 'PerDir' },
    archivo: { id: 'ArcId', tipo: 'ArcTip', ruta: 'ArcRut', nombre_original: 'ArcNomOri', mime: 'ArcMim', bytes: 'ArcByt', sha256: 'ArcSha', subido_por: 'ArcSubPor', entidad: 'ArcEnt', entidad_id: 'ArcEntId', creado_en: 'ArcCreEn', eliminado_en: 'ArcEliEn', eliminado_por: 'ArcEliPor', repositorio: 'ArcRepCod', repositorio_sec: 'ArcRepSec', borrado_en: 'ArcBorEn' },
    repositorio: { secuencia: 'RepSec', codigo: 'RepCod', nombre: 'RepNom', carpeta: 'RepCar', max_bytes: 'RepMaxByt', tipos: 'RepTip', tipos_posibles: 'RepTipPos', descripcion: 'RepDes', actualizado_en: 'RepActEn', actualizado_por: 'RepActPor', ubicacion: 'RepUbi', eliminado_en: 'RepEliEn', eliminado_por: 'RepEliPor' },
    auditoria: { id: 'AudId', usuario_id: 'AudCueId', accion: 'AudAcc', entidad: 'AudEnt', entidad_id: 'AudEntId', detalle: 'AudDet', creado_en: 'AudCreEn' },
    notificacion_quitada: { cuenta_id: 'NotQuiCueId', aviso: 'NotQuiAvi', quitada_en: 'NotQuiEn' },
    parametro: { clave: 'ParCla', valor: 'ParVal', tipo: 'ParTip', grupo: 'ParGru', descripcion: 'ParDes', minimo: 'ParMin', maximo: 'ParMax', publico: 'ParPub', orden: 'ParOrd', ayuda: 'ParAyu', actualizado_por: 'ParActPor', actualizado_en: 'ParActEn' },
    red_social: { id: 'RedId', red: 'RedTip', url: 'RedUrl', visible: 'RedVis', orden: 'RedOrd', actualizado_en: 'RedActEn', actualizado_por: 'RedActPor' },
    categoria: { id: 'CatId', nombre: 'CatNom', descripcion: 'CatDes', imagen_url: 'CatImaUrl', imagen_archivo: 'CatImaArc', activo: 'CatAct', actualizado_en: 'CatActEn', actualizado_por: 'CatActPor' },
    caracteristica: { id: 'CarId', categoria_id: 'CarCatId', nombre: 'CarNom', tipo: 'CarTip', unidad_id: 'CarUniMedId', opciones: 'CarOpc', orden: 'CarOrd', publico: 'CarPub', activo: 'CarAct', creado_en: 'CarCreEn' },
    proveedor: { id: 'PrvId', cuenta_id: 'PrvCueId', inactivo_en: 'PrvInaEn', inactivo_por: 'PrvInaPor', inactivo_motivo: 'PrvInaMot', nombre: 'PrvNom', tipo_doc: 'PrvTipDoc', numero_doc: 'PrvNumDoc', pais: 'PrvPai', ciudad: 'PrvCiu', direccion: 'PrvDir', telefono: 'PrvTel', correo: 'PrvCor', categoria_id: 'PrvCatId', imagen_url: 'PrvImaUrl', activo: 'PrvAct', creado_por: 'PrvCrePor', creado_en: 'PrvCreEn', whatsapp: 'PrvWha', actualizado_en: 'PrvActEn', actualizado_por: 'PrvActPor', logo_archivo: 'PrvLogArc', titular_id: 'PrvTitCueId' },
    proveedor_contacto: { id: 'PrvConId', proveedor_id: 'PrvConPrvId', tipo: 'PrvConTip', cuenta_id: 'PrvConCueId', nombre: 'PrvConNom', apellidos: 'PrvConApe', telefono: 'PrvConTel', email: 'PrvConEma', tipo_doc: 'PrvConTipDoc', numero_doc: 'PrvConNumDoc', cargo: 'PrvConCar', ciudad: 'PrvConCiu', direccion: 'PrvConDir', desde: 'PrvConDes', hasta: 'PrvConHas', registrado_por: 'PrvConRegPor', reemplazado_por: 'PrvConFinPor' },
    proveedor_articulo: { id: 'PrvArtId', proveedor_id: 'PrvArtPrvId', categoria_id: 'PrvArtCatId', nombre: 'PrvArtNom', descripcion: 'PrvArtDes', unidad_id: 'PrvArtUniMedId', precio: 'PrvArtPreUni',
      imagen_archivo: 'PrvArtImaArc', activo: 'PrvArtAct', creado_en: 'PrvArtCreEn', creado_por: 'PrvArtCrePor', actualizado_en: 'PrvArtActEn', actualizado_por: 'PrvArtActPor' },
    menu_grupo: { id: 'MenGruId', clave: 'MenGruCla', nombre: 'MenGruNom', orden: 'MenGruOrd', activo: 'MenGruAct', creado_en: 'MenGruCreEn', creado_por: 'MenGruCrePor', actualizado_en: 'MenGruActEn', actualizado_por: 'MenGruActPor' },
    menu_pantalla: { ruta: 'MenPanRut', grupo_id: 'MenPanGruId', orden: 'MenPanOrd', actualizado_en: 'MenPanActEn', actualizado_por: 'MenPanActPor' },
    unidad_medida: { id: 'UniMedId', nombre: 'UniMedNom', abreviatura: 'UniMedAbr', creado_en: 'UniMedCreEn', creado_por: 'UniMedCrePor',
      actualizado_en: 'UniMedActEn', actualizado_por: 'UniMedActPor' },
    proveedor_articulo_precio: { id: 'PrvArtPreId', articulo_id: 'PrvArtPrePrvArtId', antes: 'PrvArtPreAnt', despues: 'PrvArtPreNue', cuenta_id: 'PrvArtPreCueId', creado_en: 'PrvArtPreCreEn' },
    abastecimiento: { id: 'AbaId', producto_id: 'AbaProId', proveedor_id: 'AbaPrvId', articulo_id: 'AbaPrvArtId', activo: 'AbaAct', creado_en: 'AbaCreEn', creado_por: 'AbaCrePor', actualizado_en: 'AbaActEn', actualizado_por: 'AbaActPor' },
    proveedor_categoria: { proveedor_id: 'PrvCatPrvId', categoria_id: 'PrvCatCatId' },
    solicitud_categoria: { id: 'SolCatId', proveedor_id: 'SolCatPrvId', categoria_id: 'SolCatCatId', nota: 'SolCatNot', estado: 'SolCatEst',
      creada_por: 'SolCatCrePor', creada_en: 'SolCatCreEn', respondida_por: 'SolCatResPor', respondida_en: 'SolCatResEn', motivo: 'SolCatMot' },
    plantilla_mensaje: { id: 'PlaMenId', nombre: 'PlaMenNom', uso: 'PlaMenUso', texto: 'PlaMenTex', activo: 'PlaMenAct', creado_en: 'PlaMenCreEn', creado_por: 'PlaMenCrePor', actualizado_en: 'PlaMenActEn', actualizado_por: 'PlaMenActPor' },
    contacto_proveedor: { id: 'ConPrvId', proveedor_id: 'ConPrvPrvId', medio: 'ConPrvMed', fecha: 'ConPrvFec', persona_id: 'ConPrvPrvConId', nota: 'ConPrvNot', plantilla_id: 'ConPrvPlaMenId', plantilla: 'ConPrvPla',
      producto_id: 'ConPrvProId', producto: 'ConPrvPro', texto: 'ConPrvTex', creado_en: 'ConPrvCreEn', creado_por: 'ConPrvCrePor', anulado_en: 'ConPrvAnuEn', anulado_por: 'ConPrvAnuPor', anulado_motivo: 'ConPrvAnuMot',
      pedido_id: 'ConPrvPedId' },
    producto: { id: 'ProId', nombre: 'ProNom', categoria_id: 'ProCatId', descripcion: 'ProDes', imagen_url: 'ProImaUrl', precio_base: 'ProPreBas', pct_ganancia: 'ProPctGan', pct_iva: 'ProPctIva', precio_venta: 'ProPreVen', stock: 'ProSto', stock_minimo: 'ProStoMin', activo: 'ProAct', creado_por: 'ProCrePor', creado_en: 'ProCreEn', actualizado_en: 'ProActEn', actualizado_por: 'ProActPor', alias: 'ProAli', costo_transporte: 'ProCosTra' },
    producto_foto: { id: 'ProFotId', producto_id: 'ProFotProId', grande_id: 'ProFotGraId', mini_id: 'ProFotMinId', ancho: 'ProFotAnc', alto: 'ProFotAlt', principal: 'ProFotPri', creado_por: 'ProFotCrePor', creado_en: 'ProFotCreEn', eliminado_en: 'ProFotEliEn', eliminado_por: 'ProFotEliPor' },
    producto_caracteristica: { producto_id: 'ProCarProId', caracteristica_id: 'ProCarCarId', valor: 'ProCarVal' },
    usuario_documento: { id: 'UsuDocId', cuenta_id: 'UsuDocCueId', archivo_id: 'UsuDocArcId', tipo: 'UsuDocTip', titulo: 'UsuDocTit', creado_por: 'UsuDocCrePor', creado_en: 'UsuDocCreEn', eliminado_en: 'UsuDocEliEn', eliminado_por: 'UsuDocEliPor' },
    orden_compra: { id: 'OrdComId', nombre: 'OrdComNom', proveedor_id: 'OrdComPrvId', creada_por: 'OrdComCrePor', estado: 'OrdComEst', direccion_entrega: 'OrdComDirEnt', fecha_entrega: 'OrdComFecEnt', total: 'OrdComTot', motivo_rechazo: 'OrdComMotRec', creada_en: 'OrdComCreEn', actualizada_en: 'OrdComActEn' },
    orden_item: { id: 'OrdComDetId', orden_id: 'OrdComDetOrdComId', producto_id: 'OrdComDetProId', descripcion: 'OrdComDetDes', cantidad: 'OrdComDetCan', valor_unitario: 'OrdComDetValUni' },
    calificacion: { id: 'CalPrvId', orden_id: 'CalPrvOrdComId', proveedor_id: 'CalPrvPrvId', puntaje: 'CalPrvPun', puntualidad: 'CalPrvPnt', calidad: 'CalPrvCal', comentario: 'CalPrvCom', calificado_por: 'CalPrvCalPor', creada_en: 'CalPrvCreEn' },
    proveedor_desempeno: { proveedor_id: 'PrvDesPrvId', promedio: 'PrvDesPro', n: 'PrvDesCan' },
    // Pedidos (órdenes de compra). | EN: Purchase orders.
    pedido: { id: 'PedId', numero: 'PedNum', prefijo: 'PedPre', proveedor_id: 'PedPrvId', estado: 'PedEst', codigo: 'PedCod', tipo: 'PedTip', lugar_entrega: 'PedLugEnt', nota: 'PedNot', creado_en: 'PedCreEn',
      creado_por: 'PedCrePor', actualizado_en: 'PedActEn', actualizado_por: 'PedActPor', anulado_en: 'PedAnuEn', anulado_por: 'PedAnuPor', anulado_motivo: 'PedAnuMot',
      enviado_en: 'PedEnvEn', enviado_por: 'PedEnvPor', medio_envio: 'PedEnvMed', pedido_en: 'PedPedEn', pedido_por: 'PedPedPor',
      respondido_en: 'PedResEn', respondido_por: 'PedResPor', respuesta_entrega: 'PedResFecEnt', respuesta_nota: 'PedResNot',
      confirmado_en: 'PedConEn', confirmado_por: 'PedConPor', fecha_entrega: 'PedConFecEnt', confirmacion_nota: 'PedConNot',
      ronda: 'PedRon', respuesta_medio: 'PedResMed', rechazado_en: 'PedRecEn', rechazado_por: 'PedRecPor', rechazo_motivo: 'PedRecMot',
      cerrado_en: 'PedCerEn', cerrado_por: 'PedCerPor', cierre_motivo: 'PedCerMot',
      costo_en: 'PedCosEn', costo_por: 'PedCosPor', descuento: 'PedCosDes', flete: 'PedCosFle', costo_nota: 'PedCosNot' },
    pedido_detalle: { id: 'PedDetId', pedido_id: 'PedDetPedId', producto_id: 'PedDetProId', articulo_id: 'PedDetPrvArtId', cantidad: 'PedDetCan', precio: 'PedDetPreUni',
      precio_catalogo: 'PedDetPreCat', orden: 'PedDetOrd', cantidad_cotizada: 'PedDetResCan', precio_cotizado: 'PedDetResPre', cantidad_confirmada: 'PedDetConCan',
      precio_final: 'PedDetPreFin', costo_unitario: 'PedDetCosUni', flete_unitario: 'PedDetFleUni' },
    // Negociación de la cotización. | EN: Quotation negotiation.
    pedido_negociacion: { id: 'PedNegId', pedido_id: 'PedNegPedId', ronda: 'PedNegRon', tipo: 'PedNegTip', origen: 'PedNegOri', medio: 'PedNegMed', fecha_entrega: 'PedNegFecEnt',
      nota: 'PedNegNot', lineas: 'PedNegLin', total: 'PedNegTot', archivo_id: 'PedNegArcId', creado_en: 'PedNegCreEn', creado_por: 'PedNegCrePor' },
    // Recepción de pedidos: cada entrega y lo que llegó de cada producto. | EN: Order receiving.
    recepcion: { id: 'RecId', pedido_id: 'RecPedId', nota: 'RecNot', recibido_en: 'RecEn', recibido_por: 'RecPor' },
    recepcion_detalle: { id: 'RecDetId', recepcion_id: 'RecDetRecId', linea_id: 'RecDetPedDetId', buenas: 'RecDetCan', mal_estado: 'RecDetMal' },
  },
};

// Columna de la base a partir del nombre de la API, con comillas y lista para el SQL.
// EN: DB column from its API name, quoted and ready for SQL.
const col = (base, tabla, campo) => {
  const n = COLUMNAS[base][tabla]?.[campo];
  if (!n) throw new Error(`Columna desconocida: ${tabla}.${campo}`);
  return '"' + n + '"';
};

// Traduce filas de la base a nombres de la API; respeta los alias del SQL (AS n).
// EN: Translates DB rows to API names; SQL aliases (AS n) are kept.
const traductor = base => {
  const mapa = new Map();
  for (const cols of Object.values(COLUMNAS[base])) for (const [api, bd] of Object.entries(cols)) mapa.set(bd, api);
  return fila => {
    if (!fila) return fila;
    const o = {};
    for (const k in fila) o[mapa.get(k) ?? k] = fila[k];
    return o;
  };
};

module.exports = { COLUMNAS, col, traductor };
