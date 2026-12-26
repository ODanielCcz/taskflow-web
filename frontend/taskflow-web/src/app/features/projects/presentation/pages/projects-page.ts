import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  OnInit,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucidePlus, LucideRefreshCw } from '@lucide/angular';
import { LiveEvent, LiveUpdates } from '@core/live';
import { Shell } from '@shared/ui/templates/shell';
import { LocalCalendar } from '@shared/local-calendar';
import { LoadingState } from '@shared/ui/molecules/loading-state';
import { Member } from '@features/collaboration/domain/membership';
import { Project, ProjectDraft } from '../../domain/project';
import { projectProviders } from '../../providers';
import { roleLabels } from '@features/collaboration/presentation/role-labels';
import { CatalogEditor, CatalogFields } from '@shared/ui/organisms/catalog-editor';
import { ProjectMembers } from '@features/collaboration/presentation/organisms/project-members';
import { ProjectCard } from '../organisms/project-card';
import { ProjectCatalog } from '../../state/project-catalog';
import { ProjectStore } from '../../state/project-store';
import { SharingStore } from '@features/collaboration/state/sharing-store';

@Component({
  selector: 'app-projects-page',
  imports: [
    Shell,
    LoadingState,
    RouterLink,
    CatalogEditor,
    ProjectMembers,
    ProjectCard,
    LucidePlus,
    LucideRefreshCw,
  ],
  providers: projectProviders,
  templateUrl: './projects-page.html',
  styleUrl: './projects-page.css',
})
export class ProjectsPage implements OnInit {
  protected readonly fields: CatalogFields = {
    createTitle: 'Nuevo proyecto',
    editTitle: 'Editar proyecto',
    createAction: 'Crear proyecto',
    nameLabel: 'Nombre del proyecto',
    nameHint: 'Escribe el nombre del proyecto',
    pattern: '^.*\\S.*$',
    maxLength: 80,
    showIcon: true,
  };
  protected readonly catalog = inject(ProjectCatalog);
  protected readonly editor = inject(ProjectStore);
  protected readonly team = inject(SharingStore);
  protected readonly calendar = inject(LocalCalendar);
  protected readonly roles = roleLabels;
  protected readonly archived = signal(false);
  protected readonly editing = signal<Project | null | undefined>(undefined);
  protected readonly sharing = signal<Project | null>(null);
  protected readonly active = computed(() => this.catalog.projects().filter((p) => !p.archived));
  protected readonly inactive = computed(() => this.catalog.projects().filter((p) => p.archived));
  protected readonly visible = computed(() => (this.archived() ? this.inactive() : this.active()));
  protected readonly busy = computed(() => this.team.busy() || this.editor.busy());
  protected readonly refreshing = computed(
    () => this.busy() || this.catalog.loading() || this.team.inbox.loading(),
  );
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly view = inject(DestroyRef);
  constructor() {
    inject(LiveUpdates).watch(
      (event) => void this.refresh(event),
      () =>
        this.busy() || this.catalog.loading() || this.team.inbox.loading() || this.team.loading(),
    );
  }

  ngOnInit() {
    this.reload();
  }

  protected reload() {
    if (this.refreshing()) return;
    void this.catalog.loadProjects();
    void this.team.loadInbox();
  }

  private restoreFocus(id?: string) {
    if (this.view.destroyed) return;
    afterNextRender(
      () => {
        const page = this.host.nativeElement;
        // A long request must not move focus away from another control.
        if (page.ownerDocument.activeElement !== page.ownerDocument.body) return;
        const edit =
          id &&
          Array.from(page.querySelectorAll<HTMLButtonElement>('button[data-edit]')).find(
            (button) => button.dataset['edit'] === id,
          );
        (edit || page.querySelector<HTMLButtonElement>('.tabs [aria-pressed="true"]'))?.focus();
      },
      { injector: this.injector },
    );
  }

  private async refresh(event: LiveEvent) {
    const shared = this.sharing();
    if (event !== 'tasks') void this.team.loadInbox(true);
    await this.catalog.loadProjects(true);
    if (this.catalog.loading() || this.busy()) return;
    const draft = this.editing();
    if (draft && !this.catalog.project(draft.id)?.capabilities?.manageProject) {
      this.editing.set(undefined);
      this.restoreFocus();
    }
    if (!shared || this.sharing() !== shared) return;
    const project = this.catalog.project(shared.id);
    this.sharing.set(project ?? null);
    if (!project) this.restoreFocus();
    if (project && event !== 'tasks') void this.team.open(project, true);
  }

  protected edit(project: Project | null) {
    this.editor.clearWriteError();
    this.editing.set(project);
  }

  protected async save(draft: ProjectDraft) {
    const original = this.editing();
    if (await this.editor.saveProject(draft, original ?? undefined)) {
      this.archived.set(original?.archived ?? false);
      this.editing.set(undefined);
      this.restoreFocus(original?.id);
    }
  }

  protected async archive(project: Project) {
    if (project.archived || confirm('¿Archivar «' + project.name + '»? Conservarás sus tareas.')) {
      await this.editor.archive(project);
      this.restoreFocus();
    }
  }

  protected share(project: Project) {
    this.sharing.set(project);
    void this.team.open(project);
  }

  protected async remove(project: Project, member: Member) {
    const leave = member.id === this.team.userId();
    if (
      !confirm(
        leave
          ? '¿Salir de «' + project.name + '» y perder el acceso a sus tareas?'
          : '¿Retirar el acceso a ' + member.name + '?',
      )
    )
      return;
    const saved = await this.team.remove(project, member.id);
    if (saved && leave) {
      this.sharing.set(null);
      this.restoreFocus();
    }
  }

  protected async respond(id: string, accept: boolean) {
    if ((await this.team.respond(id, accept)) && accept) this.archived.set(false);
    this.restoreFocus();
  }
}
