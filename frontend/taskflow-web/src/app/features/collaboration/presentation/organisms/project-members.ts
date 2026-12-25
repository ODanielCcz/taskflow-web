import {
  afterRenderEffect,
  Component,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { LocalCalendar } from '@shared/local-calendar';
import { LoadingState } from '@shared/ui/molecules/loading-state';
import {
  InvitationDraft,
  Member,
  MemberRole,
  SharedProject,
  SentInvitation,
} from '../../domain/membership';
import { ModalDialog } from '@shared/ui/molecules/modal-dialog';
import { roleLabels } from '../role-labels';

const confirmations = {
  invite: 'Invitación creada',
  cancel: 'Invitación cancelada',
  role: 'Permisos actualizados',
  remove: 'Acceso retirado',
  retry: '',
};

@Component({
  selector: 'app-project-members',
  imports: [ModalDialog, LoadingState],
  templateUrl: './project-members.html',
  styles: `
    .person {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.6rem;
      padding: 0.8rem 0;
      border-bottom: 1px solid var(--color-line);
    }
    .person > div {
      flex: 1 1 6.25rem;
      min-width: 0;
    }
    .person small {
      display: block;
    }
    .person button {
      font-size: 0.88rem;
      min-height: 2.75rem;
      padding: 0.25rem 0.5rem;
      white-space: normal;
      max-width: 100%;
    }
    @media (max-width: 420px) {
      .person > div {
        flex-basis: 100%;
      }
      .person .btn {
        flex: 1 1 7rem;
      }
    }
    select {
      min-width: 0;
    }
  `,
})
export class ProjectMembers {
  readonly project = input.required<SharedProject>();
  readonly userId = input<string>();
  readonly members = input.required<Member[]>();
  readonly invited = input.required<SentInvitation[]>();
  readonly busy = input(false);
  readonly loading = input(false);
  readonly error = input('');
  readonly writeError = input('');
  readonly closed = output<void>();
  readonly retry = output<void>();
  readonly invite = output<InvitationDraft>();
  readonly cancelInvite = output<string>();
  readonly changeRole = output<{ id: string; role: MemberRole }>();
  readonly remove = output<Member>();
  protected readonly roles = roleLabels;
  protected readonly calendar = inject(LocalCalendar);
  protected readonly feedback = signal('');
  private readonly action = signal<{ kind: keyof typeof confirmations; id?: string } | null>(null);
  private readonly people = viewChild<ElementRef<HTMLElement>>('people');
  private readonly email = viewChild<ElementRef<HTMLInputElement>>('email');
  private readonly retryButton = viewChild<ElementRef<HTMLButtonElement>>('retryButton');
  private readonly pendingInvites = viewChild<ElementRef<HTMLElement>>('pendingInvites');
  private readonly permissions = viewChildren<ElementRef<HTMLButtonElement>>('permission');

  constructor() {
    // A confirmed write reloads the team and replaces its controls. A background refresh
    // should neither announce a write nor move the cursor out of an unfinished invitation.
    afterRenderEffect(() => {
      const action = this.action();
      if (!action || this.busy() || this.loading()) return;
      this.action.set(null);
      const failed = this.error() || this.writeError();
      if (
        !failed &&
        action.kind === 'remove' &&
        this.members().some((member) => member.id === action.id)
      )
        return;
      if (!failed) this.feedback.set(confirmations[action.kind]);
      if (document.activeElement !== document.body) return;
      const permission = this.permissions().find(
        ({ nativeElement }) => nativeElement.dataset['member'] === action.id,
      );
      const target =
        action.kind === 'cancel'
          ? (this.pendingInvites() ?? this.email())
          : action.kind === 'invite'
            ? this.email()
            : permission;
      (this.retryButton() ?? target ?? this.people())?.nativeElement.focus();
    });
  }

  protected remember(kind: keyof typeof confirmations, id?: string) {
    this.feedback.set('');
    this.action.set({ kind, id });
  }

  protected submit(email: string, role: string) {
    if (!this.busy() && (role === 'EDITOR' || role === 'VIEWER')) {
      this.remember('invite');
      this.invite.emit({ email: email.trim(), role });
    }
  }
}
