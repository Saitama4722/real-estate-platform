"""
Which saves notify IndexNow (see common/indexnow.py for the transport).

A URL is reported when it is public NOW or WAS public before the change, so
publish, edit, unpublish, archive and delete are all covered:
- property  /catalog/<slug>   public = status published + is_published
                              (an archived page stays reachable with noindex,
                              which search engines learn by re-crawling)
- article   /articles/<slug>  public = status published + published_at set
- guide     /districts/<slug> public = status published + published_at set

The previous state is read in pre_save with one indexed query, only when
IndexNow is enabled; `raw` saves (loaddata) are ignored.
"""

from django.db import transaction
from django.db.models.signals import post_delete, post_save, pre_save
from django.dispatch import receiver

from articles.models import Article
from common import indexnow
from locations.models import DistrictGuide
from properties.models import Property

_PREV = "_indexnow_prev"


def _property_state(obj):
    from properties.choices import PropertyStatus

    public = obj.status == PropertyStatus.PUBLISHED and bool(obj.is_published)
    return public, (obj.slug or "").strip(), "/catalog/{}"


def _published_state(prefix):
    def state(obj):
        public = obj.status == "published" and obj.published_at is not None
        return public, (obj.slug or "").strip(), prefix

    return state


_STATE = {
    Property: _property_state,
    Article: _published_state("/articles/{}"),
    DistrictGuide: _published_state("/districts/{}"),
}


def _remember_previous(sender, instance, raw=False, **kwargs):
    if raw or not indexnow.is_enabled() or not instance.pk:
        return
    old = sender.objects.filter(pk=instance.pk).first()
    if old is not None:
        setattr(instance, _PREV, _STATE[sender](old))


def _notify_after_save(sender, instance, raw=False, **kwargs):
    if raw or not indexnow.is_enabled():
        return
    public, slug, pattern = _STATE[sender](instance)
    if public and not slug:
        # Property.save() allocates the slug AFTER the first insert (it needs
        # the pk) with an UPDATE that fires no signal: read it back after commit.
        pk = instance.pk
        transaction.on_commit(lambda: _notify_late(sender, pk))
    paths = []
    if public and slug:
        paths.append(pattern.format(slug))
    prev = getattr(instance, _PREV, None)
    if prev:
        was_public, old_slug, _ = prev
        if was_public and old_slug and (not public or old_slug != slug):
            paths.append(pattern.format(old_slug))
    if paths:
        indexnow.notify_paths(paths)


def _notify_late(sender, pk):
    obj = sender.objects.filter(pk=pk).first()
    if obj is None:
        return
    public, slug, pattern = _STATE[sender](obj)
    if public and slug:
        indexnow.notify_paths([pattern.format(slug)])


def _notify_after_delete(sender, instance, **kwargs):
    if not indexnow.is_enabled():
        return
    public, slug, pattern = _STATE[sender](instance)
    if public and slug:
        indexnow.notify_paths([pattern.format(slug)])


for _model in _STATE:
    label = _model._meta.label_lower
    receiver(pre_save, sender=_model, dispatch_uid=f"indexnow.pre.{label}")(
        _remember_previous
    )
    receiver(post_save, sender=_model, dispatch_uid=f"indexnow.post.{label}")(
        _notify_after_save
    )
    receiver(post_delete, sender=_model, dispatch_uid=f"indexnow.del.{label}")(
        _notify_after_delete
    )
