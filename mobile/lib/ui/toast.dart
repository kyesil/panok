import 'dart:async';

import 'package:material_ui/material_ui.dart';

class _Note {
  const _Note(this.text, this.action, this.run);
  final String text;
  final String? action;
  final VoidCallback? run;
}

final _note = ValueNotifier<_Note?>(null);

/// Says something in passing. One at a time: a new one takes the place of the last.
void toast(String text, {String? action, VoidCallback? run}) => _note.value = _Note(text, action, run);
void hideToast() => _note.value = null;

/// What was said on one page is not carried over the next one.
class ToastObserver extends NavigatorObserver {
  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) { if (route is PageRoute && previousRoute != null) hideToast(); }
}

/// Shows them under the title bar: what people write in, the keyboard and the round button are all at the bottom.
/// Above the navigator, so a sheet or a dialog does not hide them.
class ToastHost extends StatefulWidget {
  const ToastHost({super.key, required this.child});
  final Widget child;
  @override
  State<ToastHost> createState() => _ToastHostState();
}

class _ToastHostState extends State<ToastHost> {
  Timer? _end;

  @override
  void initState() { super.initState(); _note.addListener(_changed); }
  @override
  void dispose() { _end?.cancel(); _note.removeListener(_changed); super.dispose(); }

  void _changed() {
    _end?.cancel();
    final note = _note.value;
    // With a screen reader an action waits until it is used or put away.
    if (note != null && (note.action == null || !MediaQuery.accessibleNavigationOf(context))) _end = Timer(Duration(seconds: note.action == null ? 4 : 6), hideToast);
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final note = _note.value;
    return Stack(children: [
      Positioned.fill(child: widget.child),
      Positioned(top: 0, left: 0, right: 0, child: SafeArea(bottom: false, child: Padding(
        padding: EdgeInsets.fromLTRB(8, (Theme.of(context).appBarTheme.toolbarHeight ?? kToolbarHeight) + 4, 8, 0),
        child: Align(alignment: Alignment.topCenter, heightFactor: 1, child: AnimatedSwitcher(
          duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 180), switchInCurve: Curves.easeOutCubic, switchOutCurve: Curves.easeInCubic,
          transitionBuilder: (child, animation) => FadeTransition(opacity: animation, child: SlideTransition(position: Tween(begin: const Offset(0, -.3), end: Offset.zero).animate(animation), child: child)),
          child: note == null ? const SizedBox.shrink() : KeyedSubtree(key: ObjectKey(note), child: _bar(context, note)),
        )),
      ))),
    ]);
  }

  Widget _bar(BuildContext context, _Note note) {
    final theme = Theme.of(context), colors = theme.colorScheme;
    return Semantics(container: true, liveRegion: true, onDismiss: hideToast, child: GestureDetector(
      onTap: hideToast, onVerticalDragUpdate: (drag) { if (drag.delta.dy < -2) hideToast(); }, excludeFromSemantics: true,
      child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 480), child: Material(
        color: colors.inverseSurface, elevation: 6, borderRadius: BorderRadius.circular(10),
        child: Padding(padding: EdgeInsets.fromLTRB(14, 2, note.action == null ? 14 : 4, 2), child: Row(mainAxisSize: MainAxisSize.min, children: [
          Flexible(child: Padding(padding: const EdgeInsets.symmetric(vertical: 10), child: Text(note.text, maxLines: 4, overflow: TextOverflow.ellipsis, style: theme.textTheme.bodyMedium!.copyWith(color: colors.onInverseSurface)))),
          if (note.action case final action?) TextButton(
            style: TextButton.styleFrom(foregroundColor: colors.inversePrimary),
            // On its way out it can still be touched; the action must not run twice.
            onPressed: () { if (_note.value != note) return; hideToast(); note.run?.call(); },
            child: Text(action),
          ),
        ])),
      )),
    ));
  }
}
