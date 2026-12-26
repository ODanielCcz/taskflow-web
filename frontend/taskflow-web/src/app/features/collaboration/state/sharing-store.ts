import { computed, inject, Injectable } from '@angular/core';
import { Session } from '@core/session';
import {
  InvitationDraft,
  Member,
  MemberRole,
  SharedProject,
  ReceivedInvitation,
  SentInvitation,
} from '../domain/membership';
import { Collaboration, MembershipChanges } from '../application/collaboration';
import { LatestQuery, MutationState } from '@core/state/requests';

@Injectable()
export class SharingStore extends MutationState {
  private readonly api = inject(Collaboration);
  private readonly catalog = inject(MembershipChanges);
  private readonly profile = inject(Session).profile;
  readonly userId = computed(() => this.profile()?.id);
  private readonly invitations = new LatestQuery<ReceivedInvitation[]>();
  readonly inbox = {
    data: this.invitations.data,
    loading: this.invitations.loading,
    error: this.invitations.error,
  };
  private readonly team = new LatestQuery<{ members: Member[]; invited: SentInvitation[] }>();
  readonly members = computed(() => this.team.data()?.members ?? []);
  readonly invited = computed(() => this.team.data()?.invited ?? []);
  readonly loading = this.team.loading;
  readonly initialLoad = computed(() => this.loading() && !this.team.data());
  readonly error = this.team.error;

  loadInbox(keepPrevious = false) {
    return this.invitations.load(() => this.api.invitations(), keepPrevious);
  }

  open(project: SharedProject, background = false) {
    if (!background) this.clearWriteError();
    return this.team.load(async () => {
      const [members, invited] = await Promise.all([
        this.api.members(project.id),
        project.capabilities?.manageMembers ? this.api.invited(project.id) : [],
      ]);
      return { members, invited };
    }, background);
  }

  respond(id: string, accept: boolean) {
    return this.save(
      () => (accept ? this.api.accept(id) : this.api.dismiss(id)),
      accept ? 'Te has unido al proyecto' : 'Invitación rechazada',
      () => Promise.all([this.loadInbox(), accept && this.catalog.loadProjects()]),
    );
  }

  invite(project: SharedProject, invite: InvitationDraft) {
    return this.save(
      () => this.api.invite(project.id, invite),
      'Invitación creada',
      () => this.open(project),
    );
  }

  cancel(project: SharedProject, id: string) {
    return this.save(
      () => this.api.dismiss(id),
      'Invitación cancelada',
      () => this.open(project),
    );
  }

  changeRole(project: SharedProject, memberId: string, role: MemberRole) {
    return this.save(
      () => this.api.updateMember(project.id, memberId, role),
      'Permisos actualizados',
      () => this.open(project),
    );
  }

  remove(project: SharedProject, memberId: string) {
    const leave = memberId === this.userId();
    return this.save(
      () => this.api.removeMember(project.id, memberId),
      leave ? 'Has salido del proyecto' : 'Acceso retirado',
      () => (leave ? this.catalog.loadProjects() : this.open(project)),
    );
  }
}
