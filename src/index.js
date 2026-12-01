import { transpilar } from './transpilador';

const entrada = document.getElementById('php');
const salida = document.getElementById('js');

document.getElementById('btnTranspilar').addEventListener('click', () => {
  salida.value = transpilar(entrada.value);
});