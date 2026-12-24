import { TestBed } from '@angular/core/testing';
import { TaskList } from './task-list';

function setup() {
  const fixture = TestBed.createComponent(TaskList);
  const root = fixture.nativeElement as HTMLElement;
  const items = [
    { id: 42, title: 'Revisar', done: false },
    { id: 7, title: 'Revisar', done: true },
  ] as const;
  fixture.componentRef.setInput('tasks', items);
  fixture.detectChanges();
  return { fixture, root, items };
}

describe('TaskList', () => {
  it('muestra el estado vacío cuando se retira la última tarea', () => {
    const { fixture, root } = setup();
    fixture.componentRef.setInput('tasks', []);
    fixture.detectChanges();
    expect(root.textContent).toContain('No tienes tareas para hoy.');
    expect(root.querySelector('input')).toBeNull();
  });

  it('propaga una vez el id correcto con títulos repetidos sin mutar el modelo', () => {
    const { fixture, root, items } = setup();
    const ids: number[] = [];
    fixture.componentInstance.toggled.subscribe((id) => ids.push(id));
    root.querySelectorAll('label').item(1).click();
    expect(ids).toEqual([7]);
    expect(items[1].done).toBe(true);
  });

  it('vincula la casilla y el tachado a la misma tarea tras reordenar', () => {
    const { fixture, root, items } = setup();
    fixture.componentRef.setInput('tasks', [...items].reverse());
    fixture.detectChanges();
    const boxes = root.querySelectorAll('input');
    expect(boxes.item(0).checked).toBe(true);
    expect(boxes.item(1).checked).toBe(false);
    expect(boxes.item(0).labels?.item(0)?.querySelector('.line-through')).toBeTruthy();
  });
});
