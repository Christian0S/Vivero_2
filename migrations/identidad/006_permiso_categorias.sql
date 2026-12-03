-- Administrar categorías y sus características (Fase 4C): gerente y administrador.
INSERT INTO permiso (codigo, descripcion) VALUES ('categorias.admin', 'Crear y editar categorías y sus características');
INSERT INTO rol_permiso (rol, permiso) VALUES ('administrador', 'categorias.admin'), ('gerente', 'categorias.admin');
