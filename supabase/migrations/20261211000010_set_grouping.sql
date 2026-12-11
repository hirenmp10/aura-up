-- Keeps supersets and circuits in completed workout history.
-- `linked` is true when the set's exercise was done back to back with the one before it.
-- Null for ungrouped and all earlier rows, so existing data needs no rewriting.
alter table public.exercise_sets add column if not exists linked boolean;
