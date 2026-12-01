function cierre(s, i) {
  let n = 0;
  for (let j = i; j < s.length; j++) {
    if ('[({'.includes(s[j])) n++;
    else if ('])}'.includes(s[j]) && --n === 0) return j;
  }
  return -1;
}

// "Hola $nombre" -> `Hola ${nombre}`
function plantilla(s) {
  if (!/(?<!\\)\$\w|\{\$/.test(s)) return s;
  let t = s.slice(1, -1).replace(/`/g, '\\`').replace(/\\\$/g, '\u0000');
  t = t.replace(/\{\$([^}]+)\}/g, (_, e) => '${' + e.replace(/->/g, '.') + '}');
  t = t.replace(/\$(\w+)(?:->(\w+))?/g, (_, v, p) => '${' + v + (p ? '.' + p : '') + '}');
  return '`' + t.replace(/\u0000/g, '\\$') + '`';
}

// array(...) y [...] -> [] u {} (si trae =>)
function arreglos(s) {
  let m;
  while ((m = /\barray\s*\(/.exec(s))) {
    const i = m.index + m[0].length - 1;
    const j = cierre(s, i);
    if (j < 0) break;
    s = s.slice(0, m.index) + '[' + s.slice(i + 1, j) + ']' + s.slice(j + 1);
  }
  const rec = (t) => {
    let out = '';
    for (let i = 0; i < t.length; i++) {
      if (t[i] !== '[') { out += t[i]; continue; }
      const j = cierre(t, i);
      if (j < 0) { out += t.slice(i); break; }
      const inner = rec(t.slice(i + 1, j));
      const prev = out.trimEnd();
      const palabra = (prev.match(/(\w+)$/) || [])[1] || '';
      const indice = /[\w)\]]$/.test(prev) && !/^(return|echo|print|in|of|case)$/.test(palabra);
      out += !indice && inner.includes('=>')
        ? '{' + inner.replace(/=>/g, ':') + '}'
        : '[' + inner + ']';
      i = j;
    }
    return out;
  };
  return rec(s);
}

export function transpilar(php) {
  const tokens = [];
  const guardar = (t) => `__T${tokens.push(t) - 1}__`;

  // 1. Quitar etiquetas y proteger strings, comentarios y decimales
  let c = php.replace(/<\?php|\?>/g, '');
  c = c.replace(
    /\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\d+\.\d+/g,
    (m) => {
      if (m[0] === '#') return guardar('//' + m.slice(1));
      if (m[0] === '"') return guardar(plantilla(m));
      return guardar(m);
    }
  );

  // 2. Concatenación
  c = c.replace(/\.=/g, '+=').replace(/\s*\.\s*/g, ' + ');

  // 3. Clases y funciones
  c = c
    .replace(/\bparent::__construct\s*\(/g, 'super(')
    .replace(/\b(?:public|private|protected)\s+static\s+function\s+/g, 'static ')
    .replace(/\b(?:public|private|protected)\s+function\s+/g, '')
    .replace(/\b__construct\b/g, 'constructor')
    .replace(/\b(?:public|private|protected|var)\s+(static\s+)?\$(\w+)/g, (_, s, n) => (s || '') + n)
    .replace(/\$this->/g, 'this.');

  // 4. for / foreach
  c = c
    .replace(/\bfor\s*\(\s*\$(\w+)\s*=/g, 'for (let $1 =')
    .replace(/foreach\s*\(\s*(.+?)\s+as\s+\$(\w+)\s*=>\s*\$(\w+)\s*\)/g,
      'for (const [$2, $3] of Object.entries($1))')
    .replace(/foreach\s*\(\s*(.+?)\s+as\s+\$(\w+)\s*\)/g, 'for (const $2 of $1)');

  // 5. Parámetros de funciones/métodos
  c = c.replace(/(\b\w+)(\s*\()([^()]*)(\)\s*\{)/g, (m, n, a, p, b) =>
    /^(if|elseif|while|for|foreach|switch|catch)$/.test(n)
      ? m
      : n + a + p.replace(/\b(?:int|string|float|bool|array)\s+(?=\$)/g, '').replace(/\$/g, '') + b);

  // 6. Arreglos y objetos
  c = arreglos(c);

  // 7. Impresión, constantes y funciones comunes
  c = c
    .replace(/\b(?:print_r|var_dump)\s*\(/g, 'console.log(')
    .replace(/\b(?:echo|print)\s+([^;]+);/g, 'console.log($1);')
    .replace(/\bdefine\s*\(\s*(__T\d+__)\s*,\s*([^;]+)\)\s*;/g,
      (_, t, v) => 'const ' + tokens[+t.slice(3, -2)].slice(1, -1) + ' = ' + v + ';')
    .replace(/\b(?:count|strlen)\s*\(\s*([^()]+?)\s*\)/g, '$1.length')
    .replace(/\barray_push\s*\(\s*([^,]+?)\s*,\s*([^()]+?)\s*\)/g, '$1.push($2)')
    .replace(/\bstrtoupper\s*\(\s*([^()]+?)\s*\)/g, '$1.toUpperCase()')
    .replace(/\bstrtolower\s*\(\s*([^()]+?)\s*\)/g, '$1.toLowerCase()');

  // 8. Operadores y palabras
  c = c
    .replace(/\belseif\b/g, 'else if')
    .replace(/\band\b/g, '&&')
    .replace(/\bor\b/g, '||')
    .replace(/\bNULL\b/g, 'null')
    .replace(/\bTRUE\b/g, 'true')
    .replace(/\bFALSE\b/g, 'false')
    .replace(/\bPHP_EOL\b/g, '"\\n"')
    .replace(/->/g, '.')
    .replace(/::/g, '.');

  // 9. Variables: $x = ... -> let x = ... (solo la primera vez)
  const declaradas = new Set();
  c = c.replace(/\$(\w+)(\s*=(?![=>]))/g, (_, n, r) => {
    if (declaradas.has(n)) return n + r;
    declaradas.add(n);
    return 'let ' + n + r;
  });
  c = c.replace(/\$/g, '');

  // 10. Restaurar strings y comentarios
  return c.replace(/__T(\d+)__/g, (_, i) => tokens[i]).trim();
}