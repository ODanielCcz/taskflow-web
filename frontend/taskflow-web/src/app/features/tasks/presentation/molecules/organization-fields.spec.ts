import {
  ownerAccess,
  viewerAccess,
  editorAccess,
  archivedAccess,
} from '../../../../../../testing/capabilities';
import { TestBed } from '@angular/core/testing';
import { Project } from '@features/projects/domain/project';
import { ProjectSelect } from './project-select';
import { TagField } from './tag-field';
import { TaskLabels } from './task-labels';

const personal: Project = {
  id: 'a',
  ownerId: 'u',
  name: 'Uni',
  icon: 'book',
  color: '#abcdef',
  role: 'OWNER',
  capabilities: ownerAccess,
  archived: false,
  total: 5,
  completed: 3,
};
const shared: Project = {
  ...personal,
  id: 'b',
  name: 'Grupo',
  ownerId: 'v',
  role: 'EDITOR',
  capabilities: editorAccess,
};
const archive: Project = {
  ...personal,
  id: 'c',
  name: 'Archivo',
  archived: true,
  capabilities: archivedAccess,
};
const viewer: Project = { ...shared, id: 'd', role: 'VIEWER', capabilities: viewerAccess };
const projects = [personal, shared, archive, viewer];
const labels = [
  { name: 'Web', id: 'l', ownerId: 'u', mine: true, color: '#112233' },
  { name: 'Web', id: 'm', ownerId: 'v', mine: false, color: '#ff2233' },
  { name: 'Móvil', id: 'n', ownerId: 'u', mine: true, color: '#00ff33' },
];

it('diferencia crear, editar y filtrar, preservando asignaciones de solo lectura', () => {
  const fixture = TestBed.createComponent(ProjectSelect);
  const host: HTMLElement = fixture.nativeElement;
  const ids = () => {
    fixture.detectChanges();
    return Array.from(host.querySelectorAll('option'), (o) => o.value);
  };
  const set = (key: string, val: unknown) => fixture.componentRef.setInput(key, val);
  set('projects', projects);
  expect(ids()).toEqual(['', 'a', 'b']);
  set('originalId', null);
  expect(ids()).toEqual(['', 'a']);
  set('originalId', 'b');
  set('value', 'b');
  ids();
  expect(host.querySelector('select')?.disabled).toBe(true);
  expect(host.querySelector('select')?.value).toBe('b');
  set('originalId', 'c');
  set('value', 'c');
  expect(ids()).toEqual(['', 'a', 'c']);
  expect(host.querySelector('select')?.value).toBe('c');
  set('mode', 'filter');
  expect(ids()).toEqual(['', 'none', 'a', 'b', 'c', 'd']);
});

it('no sustituye la selección cuando el catálogo tarda en llegar', () => {
  const fixture = TestBed.createComponent(ProjectSelect);
  const host: HTMLElement = fixture.nativeElement;
  fixture.componentRef.setInput('value', 'b');
  fixture.detectChanges();
  expect(host.querySelector('select')?.value).toBe('b');
  fixture.componentRef.setInput('projects', projects);
  fixture.detectChanges();
  expect(host.querySelector('select')?.value).toBe('b');
});

it('sugiere etiquetas del propietario y conserva los nombres escritos manualmente', () => {
  const fixture = TestBed.createComponent(TagField);
  const host: HTMLElement = fixture.nativeElement;
  fixture.componentRef.setInput('labels', labels);
  fixture.componentRef.setInput('value', 'Curso, W');
  fixture.detectChanges();
  expect(host.querySelector('option')?.value).toBe('Curso, Web');
  const buttons = host.querySelectorAll('button');
  expect(buttons).toHaveLength(2);
  buttons[0]?.click();
  expect(fixture.componentInstance.value()).toBe('Curso, Web');
  fixture.detectChanges();
  buttons[0]?.click();
  expect(fixture.componentInstance.value()).toBe('Curso');
  fixture.componentRef.setInput('ownerId', 'v');
  fixture.detectChanges();
  expect(host.querySelectorAll('button')).toHaveLength(1);
});

it('resuelve el color de una etiqueta según el propietario de su proyecto', () => {
  const fixture = TestBed.createComponent(TaskLabels);
  const host: HTMLElement = fixture.nativeElement;
  fixture.componentRef.setInput('tags', ['Web']);
  fixture.componentRef.setInput('labels', labels);
  fixture.componentRef.setInput('project', shared);
  fixture.detectChanges();
  expect(host.textContent).toContain('#Web');
  expect(host.textContent).toContain(shared.name);
  expect(host.querySelector<HTMLElement>('.tag')?.style.getPropertyValue('--hue')).toBe('#ff2233');
});
