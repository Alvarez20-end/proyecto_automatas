function cierre(s, i) {                                   // Busca el cierre del paréntesis/corchete/llave que abre en la posición i
  let n = 0;                                              // Contador de nivel de anidación
  for (let j = i; j < s.length; j++) {                    // Recorre el texto desde la posición i
    if ('[({'.includes(s[j])) n++;                        // Si es apertura, sube el nivel
    else if ('])}'.includes(s[j]) && --n === 0) return j; // Si es cierre y el nivel llega a 0, devuelve esa posición
  }
  return -1;                                              // Si nunca cierra, devuelve -1
}

// "Hola $nombre" -> `Hola ${nombre}`
function plantilla(s) {                                   // Convierte un string PHP con variables en template string de JS
  if (!/(?<!\\)\$\w|\{\$/.test(s)) return s;             // Si no tiene $variable ni {$, lo deja igual
  let t = s.slice(1, -1)                                  // Quita las comillas de los extremos
    .replace(/`/g, '\\`')                                 // Escapa las comillas invertidas
    .replace(/\\\$/g, '\u0000');                          // Protege los \$ (dólar escapado) con un marcador temporal
  t = t.replace(/\{\$([^}]+)\}/g,                         // Convierte {$obj->prop} ...
    (_, e) => '${' + e.replace(/->/g, '.') + '}');        // ... en ${obj.prop}
  t = t.replace(/\$(\w+)(?:->(\w+))?/g,                   // Convierte $var o $var->prop ...
    (_, v, p) => '${' + v + (p ? '.' + p : '') + '}');    // ... en ${var} o ${var.prop}
  return '`' + t.replace(/\u0000/g, '\\$') + '`';        // Restaura los \$ y envuelve en comillas invertidas
}

// array(...) y [...] -> [] u {} (si trae =>)
function arreglos(s) {                                    // Convierte arreglos PHP en arreglos u objetos JS
  let m;                                                  // Guarda cada coincidencia de "array("
  while ((m = /\barray\s*\(/.exec(s))) {                  // Mientras encuentre "array(" en el texto
    const i = m.index + m[0].length - 1;                  // Posición del paréntesis de apertura
    const j = cierre(s, i);                               // Posición del paréntesis de cierre
    if (j < 0) break;                                     // Si no hay cierre, se detiene
    s = s.slice(0, m.index) + '[' + s.slice(i + 1, j) + ']' + s.slice(j + 1); // Reemplaza array( ... ) por [ ... ]
  }
  const rec = (t) => {                                    // Función recursiva que procesa los corchetes
    let out = '';                                         // Resultado acumulado
    for (let i = 0; i < t.length; i++) {                  // Recorre carácter por carácter
      if (t[i] !== '[') { out += t[i]; continue; }        // Si no es "[", lo copia tal cual
      const j = cierre(t, i);                             // Busca el "]" correspondiente
      if (j < 0) { out += t.slice(i); break; }            // Si no cierra, copia el resto y termina
      const inner = rec(t.slice(i + 1, j));               // Procesa recursivamente el contenido interno
      const prev = out.trimEnd();                         // Texto previo sin espacios finales
      const palabra = (prev.match(/(\w+)$/) || [])[1] || ''; // Última palabra antes del corchete
      const indice = /[\w)\]]$/.test(prev) && !/^(return|echo|print|in|of|case)$/.test(palabra); // ¿Es un índice como $a[0] y no un arreglo nuevo?
      out += !indice && inner.includes('=>')              // Si no es índice y tiene "=>" (clave => valor)...
        ? '{' + inner.replace(/=>/g, ':') + '}'           // ... lo convierte en objeto { clave: valor }
        : '[' + inner + ']';                              // Si no, lo deja como arreglo [ ]
      i = j;                                              // Salta hasta el cierre ya procesado
    }
    return out;                                           // Devuelve el texto convertido
  };
  return rec(s);                                          // Inicia la conversión
}

export function transpilar(php) {                         // Función principal: recibe código PHP y devuelve JavaScript
  const tokens = [];                                      // Lista donde se guardan strings y comentarios protegidos
  const guardar = (t) => `__T${tokens.push(t) - 1}__`;    // Guarda un texto y devuelve un marcador __T0__, __T1__...

  // 1. Quitar etiquetas y proteger strings, comentarios y decimales
  let c = php.replace(/<\?php|\?>/g, '');                 // Elimina las etiquetas <?php y ?>
  c = c.replace(
    /\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\d+\.\d+/g, // Detecta comentarios, strings y decimales
    (m) => {
      if (m[0] === '#') return guardar('//' + m.slice(1)); // Comentario # -> lo convierte a //
      if (m[0] === '"') return guardar(plantilla(m));      // String con comillas dobles -> template string si lleva variables
      return guardar(m);                                   // Los demás (comentarios, comillas simples, decimales) se guardan igual
    }
  );

  // 2. Concatenación
  c = c.replace(/\.=/g, '+=').replace(/\s*\.\s*/g, ' + '); // En PHP "." une textos; en JS se usa "+" (y .= pasa a +=)

  // 3. Clases y funciones
  c = c
    .replace(/\bparent::__construct\s*\(/g, 'super(')      // parent::__construct( -> super(
    .replace(/\b(?:public|private|protected)\s+static\s+function\s+/g, 'static ') // Métodos estáticos
    .replace(/\b(?:public|private|protected)\s+function\s+/g, '') // Quita visibilidad de los métodos
    .replace(/\b__construct\b/g, 'constructor')           // __construct -> constructor
    .replace(/\b(?:public|private|protected|var)\s+(static\s+)?\$(\w+)/g, (_, s, n) => (s || '') + n) // Propiedades: quita visibilidad y $
    .replace(/\$this->/g, 'this.');                       // $this-> -> this.

  // 4. for / foreach
  c = c
    .replace(/\bfor\s*\(\s*\$(\w+)\s*=/g, 'for (let $1 =') // for ($i = ... -> for (let i = ...
    .replace(/foreach\s*\(\s*(.+?)\s+as\s+\$(\w+)\s*=>\s*\$(\w+)\s*\)/g,
      'for (const [$2, $3] of Object.entries($1))')       // foreach ($a as $k => $v) -> for (const [k, v] of Object.entries(a))
    .replace(/foreach\s*\(\s*(.+?)\s+as\s+\$(\w+)\s*\)/g, 'for (const $2 of $1)'); // foreach ($a as $v) -> for (const v of a)

  // 5. Parámetros de funciones/métodos
  c = c.replace(/(\b\w+)(\s*\()([^()]*)(\)\s*\{)/g, (m, n, a, p, b) => // Busca cabeceras tipo nombre(params) {
    /^(if|elseif|while|for|foreach|switch|catch)$/.test(n)  // Si es una estructura de control...
      ? m                                                  // ... no la toca
      : n + a + p.replace(/\b(?:int|string|float|bool|array)\s+(?=\$)/g, '').replace(/\$/g, '') + b); // Si es función: quita tipos y $ de los parámetros

  // 6. Arreglos y objetos
  c = arreglos(c);                                         // Convierte arreglos PHP a arreglos/objetos JS

  // 7. Impresión, constantes y funciones comunes
  c = c
    .replace(/\b(?:print_r|var_dump)\s*\(/g, 'console.log(') // print_r / var_dump -> console.log
    .replace(/\b(?:echo|print)\s+([^;]+);/g, 'console.log($1);') // echo / print -> console.log
    .replace(/\bdefine\s*\(\s*(__T\d+__)\s*,\s*([^;]+)\)\s*;/g,
      (_, t, v) => 'const ' + tokens[+t.slice(3, -2)].slice(1, -1) + ' = ' + v + ';') // define("X", v) -> const X = v;
    .replace(/\b(?:count|strlen)\s*\(\s*([^()]+?)\s*\)/g, '$1.length') // count() / strlen() -> .length
    .replace(/\barray_push\s*\(\s*([^,]+?)\s*,\s*([^()]+?)\s*\)/g, '$1.push($2)') // array_push($a, $x) -> a.push(x)
    .replace(/\bstrtoupper\s*\(\s*([^()]+?)\s*\)/g, '$1.toUpperCase()') // strtoupper -> toUpperCase
    .replace(/\bstrtolower\s*\(\s*([^()]+?)\s*\)/g, '$1.toLowerCase()'); // strtolower -> toLowerCase

  // 8. Operadores y palabras
  c = c
    .replace(/\belseif\b/g, 'else if')                     // elseif -> else if
    .replace(/\band\b/g, '&&')                             // and -> &&
    .replace(/\bor\b/g, '||')                              // or -> ||
    .replace(/\bNULL\b/g, 'null')                          // NULL -> null
    .replace(/\bTRUE\b/g, 'true')                          // TRUE -> true
    .replace(/\bFALSE\b/g, 'false')                        // FALSE -> false
    .replace(/\bPHP_EOL\b/g, '"\\n"')                      // PHP_EOL -> salto de línea
    .replace(/->/g, '.')                                   // Acceso a propiedad: -> pasa a .
    .replace(/::/g, '.');                                  // Acceso estático: :: pasa a .

  // 9. Variables: $x = ... -> let x = ... (solo la primera vez)
  const declaradas = new Set();                            // Variables que ya se declararon con let
  c = c.replace(/\$(\w+)(\s*=(?![=>]))/g, (_, n, r) => {   // Busca asignaciones $x = (sin confundir con == o =>)
    if (declaradas.has(n)) return n + r;                   // Si ya se declaró, solo quita el $
    declaradas.add(n);                                     // Si es la primera vez, la registra
    return 'let ' + n + r;                                 // y la declara con let
  });
  c = c.replace(/\$/g, '');                                // Quita los $ restantes de las variables

  // 10. Restaurar strings y comentarios
  return c.replace(/__T(\d+)__/g, (_, i) => tokens[i]).trim(); // Reemplaza los marcadores por los textos originales y devuelve el resultado
}