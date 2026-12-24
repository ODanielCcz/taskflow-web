import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: 5, duration: '20s',
  thresholds: {
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
    http_req_duration: ['p(95)<1000'],
  },
};

export default function () {
  const day = new Date().toISOString().slice(0, 10);
  const routes = [
    'page?priority=HIGH&size=30',
    'page?status=PENDING&after=' + day,
    'page?q=Informe&size=30',
    'counters?day=' + day,
    'month?day=' + day,
  ];
  const route = (__ITER + __VU) % routes.length;
  const res = http.get('https://api:8080/api/tasks/' + routes[route], {
    headers: { Authorization: 'Bearer ' + __ENV.BENCH_ACCESS },
  });
  check(res, { 'respuesta válida': r => r.status === 200 && (
    route < 3 ? r.json().items.length > 0 :
    route === 3 ? r.json().total === 10000 : Object.keys(r.json()).length > 0
  ) });
  sleep(0.1);
}
