import { vi } from 'vitest';
import type { Draft } from '../domain/task';
import { CreateTask } from './create-task';

const draft: Draft = {
  title: 'Reservar',
  description: null,
  category: null,
  dueDate: null,
  priority: 'NORMAL',
  tags: ['viaje'],
};

function setup() {
  let counter = 0;
  const create = vi.fn(async (_draft: Draft, key: string) => ({ id: 'task-' + key }));
  const command = new CreateTask({ create }, () => 'key-' + ++counter);
  return { command, create };
}

it('conserva la clave si se pierde la respuesta y la renueva al confirmar el alta', async () => {
  const { command, create } = setup();
  create.mockRejectedValueOnce(new Error('Sin red'));
  await expect(command.execute(draft)).rejects.toThrow('Sin red');
  await command.execute({
    tags: ['viaje'],
    title: draft.title,
    priority: draft.priority,
    category: null,
    description: null,
    dueDate: null,
  });
  await command.execute(draft);
  expect(create.mock.calls.map(([, key]) => key)).toEqual(['key-1', 'key-1', 'key-2']);
});

it('cambia la clave si se modifica el proyecto o se abre otro borrador', async () => {
  const { command, create } = setup();
  create.mockRejectedValueOnce(new Error('Sin red')).mockRejectedValueOnce(new Error('Sin red'));
  await expect(command.execute(draft)).rejects.toThrow('Sin red');
  const other = { ...draft, projectId: 'p' };
  await expect(command.execute(other)).rejects.toThrow('Sin red');
  command.reset();
  await command.execute(other);
  expect(create.mock.calls.map(([, key]) => key)).toEqual(['key-1', 'key-2', 'key-3']);
});
