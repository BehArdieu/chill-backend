import { cancellationPush, cancellationRecipients } from './event-cancel';

describe('annulation d’un événement', () => {
  it('prévient les inscrits qui ont un token, pas le créateur', () => {
    const recipients = cancellationRecipients({
      creatorId: 'Creator',
      participants: [
        { id: 'creator', expo_push_token: 'ExponentPushToken[creator]' },
        { id: 'lea', expo_push_token: '  ExponentPushToken[lea]  ' },
        { id: 'lea', expo_push_token: 'ExponentPushToken[lea]' },
        { id: 'sans', expo_push_token: null },
      ],
    });

    expect(recipients).toEqual([{ id: 'lea', token: 'ExponentPushToken[lea]' }]);
  });

  it('met le titre de l’événement dans le corps', () => {
    expect(cancellationPush('ExponentPushToken[abc]', 'Pique-nique')).toEqual({
      to: 'ExponentPushToken[abc]',
      title: 'Événement annulé',
      body: 'Pique-nique',
      sound: 'default',
    });
  });

  it('annonce le remboursement quand l’événement est payant', () => {
    expect(cancellationPush('ExponentPushToken[abc]', 'Pique-nique', true).body)
      .toBe('Pique-nique. Ton billet sera remboursé.');
  });
});
