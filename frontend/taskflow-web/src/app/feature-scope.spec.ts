import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { createEnvironmentInjector, EnvironmentInjector, Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Session } from '@core/session';
import { activityProviders } from '@features/activity/providers';
import { ActivityReader } from '@features/activity/application/activity-reader';
import { Collaboration } from '@features/collaboration/application/collaboration';
import { LabelReader, LabelWriter } from '@features/labels/application/labels';
import { labelProviders } from '@features/labels/providers';
import { ProjectReader, ProjectWriter } from '@features/projects/application/projects';
import { projectProviders } from '@features/projects/providers';
import { taskProviders } from '@features/tasks/providers';
import { TaskReader, TaskWriter } from '@features/tasks/application/tasks';
import { TaskCatalog } from '@features/tasks/state/task-catalog';

function scope(providers: Provider[]) {
  const session = { owner: 'one', profile: () => ({ id: 'ana' }) };
  const injector = createEnvironmentInjector(
    [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: Session, useValue: session },
      ...providers,
    ],
    TestBed.inject(EnvironmentInjector),
  );
  return injector;
}

it('historial solo requiere sus eventos y la lectura de proyectos', () => {
  const view = scope(activityProviders);
  try {
    expect(view.get(ActivityReader)).toBeDefined();
    expect(view.get(ProjectReader)).toBeDefined();
    expect(view.get(ProjectReader)).not.toHaveProperty('createProject');
    expect(view.get(ProjectWriter, null)).toBeNull();
    expect(view.get(LabelReader, null)).toBeNull();
    expect(view.get(Collaboration, null)).toBeNull();
    expect(view.get(TaskWriter, null)).toBeNull();
  } finally {
    view.destroy();
  }
});

it('el escritorio comparte el adaptador de tareas y limita los catálogos a lectura', () => {
  const view = scope(taskProviders);
  try {
    expect(view.get(TaskReader)).toBe(view.get(TaskWriter));
    expect(view.get(ProjectReader)).toBeDefined();
    expect(view.get(ProjectReader)).not.toHaveProperty('createProject');
    expect(view.get(LabelReader)).toBeDefined();
    expect(view.get(LabelReader)).not.toHaveProperty('createLabel');
    expect(view.get(ProjectWriter, null)).toBeNull();
    expect(view.get(LabelWriter, null)).toBeNull();
    expect(view.get(Collaboration, null)).toBeNull();
    expect(view.get(ActivityReader, null)).toBeNull();
  } finally {
    view.destroy();
  }
});

it('cada editor registra sus propios permisos de escritura', () => {
  const projects = scope(projectProviders);
  const labels = scope(labelProviders);
  try {
    expect(projects.get(ProjectWriter)).toBeDefined();
    expect(projects.get(Collaboration)).toBeDefined();
    expect(projects.get(LabelWriter, null)).toBeNull();
    expect(labels.get(LabelWriter)).toBeDefined();
    expect(labels.get(ProjectWriter, null)).toBeNull();
    expect(labels.get(Collaboration, null)).toBeNull();
  } finally {
    projects.destroy();
    labels.destroy();
  }
});

it('compone el catálogo de tareas con dos lectores y sin transporte HTTP', async () => {
  const projects: ProjectReader = { projects: async () => [] };
  const labels: LabelReader = {
    labels: async () => [{ id: 'tag', ownerId: 'ana', name: 'Clase', color: '#339966' }],
  };
  TestBed.configureTestingModule({
    providers: [
      ...taskProviders,
      { provide: Session, useValue: { owner: 'one', profile: () => ({ id: 'ana' }) } },
      { provide: ProjectReader, useValue: projects },
      { provide: LabelReader, useValue: labels },
    ],
  });
  const catalog = TestBed.inject(TaskCatalog);
  await catalog.loadCatalog();
  expect(catalog.labels()[0]?.mine).toBe(true);
  expect(catalog.projects()).toEqual([]);
  expect(catalog.labelsForFilter()).toEqual(['Clase']);
  expect('set' in catalog.labels).toBe(false);
  expect('set' in catalog.projects).toBe(false);
});
