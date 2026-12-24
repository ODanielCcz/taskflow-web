import { inject, Injectable } from '@angular/core';
import { ApiClient } from '@core/http/api-client';
import { Collaboration } from '../application/collaboration';
import type {
  InvitationDraft,
  Member,
  MemberRole,
  ReceivedInvitation,
  SentInvitation,
} from '../domain/membership';

@Injectable()
export class HttpCollaboration implements Collaboration {
  private readonly api = inject(ApiClient);

  members(projectId: string) {
    return this.api.request<Member[]>('GET', 'projects/' + projectId + '/members');
  }
  updateMember(projectId: string, userId: string, role: MemberRole) {
    return this.api.request('PUT', 'projects/' + projectId + '/members/' + userId, { role });
  }
  removeMember(projectId: string, userId: string) {
    return this.api.request('DELETE', 'projects/' + projectId + '/members/' + userId);
  }
  invitations() {
    return this.api.request<ReceivedInvitation[]>('GET', 'invitations');
  }
  invited(projectId: string) {
    return this.api.request<SentInvitation[]>('GET', 'projects/' + projectId + '/invitations');
  }
  invite(projectId: string, data: InvitationDraft) {
    return this.api.request<{ id: string }>('POST', 'projects/' + projectId + '/invitations', data);
  }
  accept(id: string) {
    return this.api.request('POST', 'invitations/' + id + '/accept');
  }
  dismiss(id: string) {
    return this.api.request('DELETE', 'invitations/' + id);
  }
}
