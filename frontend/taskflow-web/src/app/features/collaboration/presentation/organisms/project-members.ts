import { Component, inject, input, output } from '@angular/core';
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
      min-height: 2.5rem;
      padding: 0.25rem 0.5rem;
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
  protected submit(email: string, role: string) {
    if (!this.busy() && (role === 'EDITOR' || role === 'VIEWER'))
      this.invite.emit({ email: email.trim(), role });
  }
}
