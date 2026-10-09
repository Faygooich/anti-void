import type { GameSession } from '../../game/GameSession';
import { useI18n } from '../../i18n';
import { LIMITS } from '../../model/schemas';
import type { ObjectBoard, SubspaceObject } from '../../types/subspace';
import { NumberField, Section, Segmented, TextField } from '../../ui/primitives/controls';
import { EditorGameContext, VarNameField } from './VarsUI';

/**
 * A leaderboard: which player variable it ranks by, its title, how many places, and whether the
 * biggest or the smallest comes first. Players who never set the variable aren't on it.
 */
export function BoardSection(props: { obj: SubspaceObject; set(o: SubspaceObject): void; game: GameSession }) {
  const { t } = useI18n();
  const { obj } = props;
  const board = obj.board;
  if (!board) return null;
  const setBoard = (next: ObjectBoard) => props.set({ ...obj, board: next });
  return (
    <EditorGameContext.Provider value={props.game}>
      <Section title={t('section_board')} defaultOpen>
        <VarNameField label={t('boardVar')} scope="player" value={board.name} onChange={(name) => setBoard({ ...board, name })} />
        <TextField label={t('boardTitle')} value={board.title} maxLength={LIMITS.maxAchievementName} onChange={(title) => setBoard({ ...board, title })} />
        <NumberField label={t('boardTop')} value={board.top} min={1} max={LIMITS.maxBoardTop} step={1} wide onChange={(top) => setBoard({ ...board, top: Math.round(top) })} />
        <div className="field">
          <span>{t('boardOrder')}</span>
          <Segmented<ObjectBoard['order']>
            value={board.order}
            onChange={(order) => setBoard({ ...board, order })}
            options={[
              { value: 'desc', label: t('boardOrderDesc') },
              { value: 'asc', label: t('boardOrderAsc') },
            ]}
          />
        </div>
        <span className="tiny muted">{t('boardHint')}</span>
      </Section>
    </EditorGameContext.Provider>
  );
}
