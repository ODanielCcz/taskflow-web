import { TestBed } from '@angular/core/testing';
import { ProgressBar } from './progress-bar';

it('anuncia el avance incluso sin tareas y actualiza la descripción de subtareas', () => {
  const fixture = TestBed.createComponent(ProgressBar);
  fixture.componentRef.setInput('label', 'Avance');
  fixture.componentRef.setInput('value', 0);
  fixture.componentRef.setInput('total', 0);
  fixture.detectChanges();
  const bar: HTMLProgressElement = fixture.nativeElement.querySelector('progress');
  expect(bar.position).toBe(0);
  expect(bar.getAttribute('aria-label')).toBe('Avance');
  fixture.componentRef.setInput('total', 4);
  fixture.componentRef.setInput('value', 1);
  fixture.componentRef.setInput('description', '1 de 4 subtareas completadas');
  fixture.detectChanges();
  expect(bar.position).toBe(0.25);
  expect(bar.getAttribute('aria-valuetext')).toBe('1 de 4 subtareas completadas');
});
