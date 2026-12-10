const sum = require("lodash/sum")
const create = require("lodash/create")
const isFunction = require("lodash/isFunction")
const seq = require("reaks/seq")
const child = require("reaks/child")
const style = require("reaks/style")
const onEvent = require("reaks/onEvent")
const { observable } = require("kobs")
const withSize = require("./withSize")

const { autorun } = require("kobs")
const sizeDetector = require("./sizeDetector")

const attrDefer = (attr, getValue) => domNode =>
  autorun(() => {
    const val = getValue()
    setTimeout(() => (domNode[attr] = val))
  })

const listWindow =
  ({ getItemIds, getRange, createCmp, itemHeight, getItemTop }) =>
  parentNode => {
    const createItem = id =>
      seq([
        style({
          position: "absolute",
          minWidth: "100%",
          boxSizing: "border-box",
        }),
        style(
          isFunction(itemHeight)
            ? () => ({
                height: itemHeight(id),
              })
            : { height: itemHeight }
        ),
        style(() => ({
          top: getItemTop(id) + "px",
        })),
        createCmp(id),
      ])

    // éléments montés : id -> fonction de démontage, id -> noeud DOM
    const domNodes = new Map()
    const cmps = new Map()
    let currentFullIds = []
    let currentRange = [0, 0]

    // sans erreur si le noeud a déjà été retiré ou déplacé par un tiers (navigateur, extension) : cf. reaks/text
    const removeNode = n => {
      if (n.parentNode) n.parentNode.removeChild(n)
    }

    let nodeRecycling = []
    const flushRecycling = () => {
      nodeRecycling.forEach(removeNode)
      nodeRecycling = []
    }

    const addItem = id => {
      let domNode = nodeRecycling.pop()
      if (domNode) {
        // vidé avant réutilisation : un démontage interrompu, ou des noeuds ajoutés par un tiers (ex : texte
        // remplacé par la détection de numéros/dates de Chrome iOS), laisseraient le contenu d'un autre élément
        domNode.textContent = ""
      } else {
        domNode = document.createElement("div")
        parentNode.appendChild(domNode)
      }
      // enregistré avant le montage : un montage qui échoue laisse le noeud à recycler au prochain sync
      domNodes.set(id, domNode)
      cmps.set(id, null)
      cmps.set(id, createItem(id)(domNode))
    }

    const removeItem = id => {
      const unmount = cmps.get(id)
      cmps.delete(id)
      const domNode = domNodes.get(id)
      domNodes.delete(id)
      if (domNode) nodeRecycling.push(domNode)
      unmount && unmount()
    }

    // Réconcilie les éléments montés avec ceux de la fenêtre courante (currentFullIds.slice(currentRange)).
    // On compare à ce qui est réellement monté, et non à l'état précédent supposé (diff incrémental de plage ou de liste) :
    // - un id en double dans la liste n'est monté qu'une fois (avant : monté 2 fois puis démonté 2 fois, "unmount is not a function") ;
    // - une exception en cours de route (montage ou démontage d'un élément) ne désynchronise pas les runs suivants ;
    // - un sync relancé pendant un sync (montage d'un élément qui modifie un observable dont dépend la liste ou la plage)
    //   est différé à la fin du sync en cours, au lieu de s'exécuter sur un état intermédiaire.
    let syncing = false
    let syncPending = false
    const sync = () => {
      if (syncing) {
        syncPending = true
        return
      }
      syncing = true
      try {
        do {
          syncPending = false
          const wanted = new Set(
            currentFullIds.slice(currentRange[0], currentRange[1])
          )
          Array.from(cmps.keys()).forEach(id => {
            if (!wanted.has(id)) removeItem(id)
          })
          wanted.forEach(id => {
            if (!cmps.has(id)) addItem(id)
          })
        } while (syncPending)
      } finally {
        syncing = false
        flushRecycling()
      }
    }

    const cancelValueObservation = autorun(() => {
      const newFullIds = getItemIds()
      currentFullIds = newFullIds && newFullIds.slice ? newFullIds : []
      sync()
    }, "listWindowGetValue")
    const cancelRangeObservation = autorun(() => {
      const newRange = getRange()
      // la plupart des événements scroll ne changent pas la plage rendue
      if (
        newRange[0] === currentRange[0] &&
        newRange[1] === currentRange[1]
      ) {
        return
      }
      currentRange = newRange
      sync()
    }, "listWindowGetRange")
    return () => {
      cancelValueObservation()
      cancelRangeObservation()
      cmps.forEach(unmount => unmount && unmount())
      domNodes.forEach(removeNode)
    }
  }

// pré-rendu avant et après exprimé en px (hauteurs variables)
const overscanPx = 500

module.exports = ({
  itemHeight: itemHeightArg,
  item,
  getDefaultVisibleItem: getDefaultVisibleItemGetter,
  disableEnsureItemVisible: getDisableEnsureItemVisibleFn,
  onScroll,
  listAvailWidthObs, // observable à fournir pour activer l'option
  selfSizingHeight, // hauteur variable en fonction du contenu et d'un éventuel max,
  selfSizingMaxItems, // si selfSizingHeight = true, hauteur maximale calculée selon la taille des selfSizingMaxItems premiers éléments
}) => {
  return withSize(ctx => {
    const onScrollCb = onScroll && onScroll(ctx)
    const listAvailWidth = listAvailWidthObs && listAvailWidthObs(ctx)

    const getItemIds = observable(
      isFunction(ctx.value) ? () => ctx.value() || [] : ctx.value || []
    )
    const itemHeight = isFunction(itemHeightArg)
      ? itemHeightArg(ctx)
      : itemHeightArg

    const getItemTop = isFunction(itemHeight)
      ? id => {
          const idx = getItemIds().indexOf(id)
          if (idx === -1) return

          return sum(getItemIds().slice(0, idx).map(itemHeight))
        }
      : id => {
          const idx = getItemIds().indexOf(id)
          if (idx === -1) return
          return idx * itemHeight
        }

    let getDefaultVisibleItem =
        getDefaultVisibleItemGetter && getDefaultVisibleItemGetter(ctx),
      disableEnsureItemVisible,
      scrollTop = 0,
      defaultScrollTop = () => 0
    if (getDefaultVisibleItem && !selfSizingHeight) {
      disableEnsureItemVisible = getDisableEnsureItemVisibleFn(ctx)

      defaultScrollTop = () => {
        const scrollWindowTop = scrollTop
        const itemId = getDefaultVisibleItem()
        if (itemId == null) {
          return scrollWindowTop
        }

        const itemTop = getItemTop(itemId)
        const itemBottom =
          itemTop + (isFunction(itemHeight) ? itemHeight(itemId) : itemHeight)
        const containerHeight = ctx.size().height || 0
        const scrollWindowBottom = scrollWindowTop + containerHeight

        if (itemTop >= scrollWindowTop && itemBottom <= scrollWindowBottom) {
          // item already visible
          return scrollWindowTop
        } else if (itemBottom > scrollWindowTop) {
          return itemBottom - containerHeight
        } else if (itemTop < scrollWindowTop) {
          return itemTop
        }

        // in other cases, don't scroll
        return scrollWindowTop
      }
    }

    const scrollTopObs = observable()
    const setScrollTop = value => {
      // console.log("scroll event", Math.abs(scrollTop - value))
      scrollTop = value
      scrollTopObs(value)
    }

    let programmaticScroll = false

    const getRange = isFunction(itemHeight)
      ? () => {
          const containerHeight = ctx.size().height
          const scrollTop = scrollTopObs()
          let idx = 0
          let heightSum = 0
          const ids = getItemIds()
          while (heightSum < Math.max(0, scrollTop - overscanPx)) {
            heightSum += itemHeight(ids[idx])
            idx++
          }
          const startIndex = idx
          while (
            heightSum < scrollTop + containerHeight + overscanPx &&
            idx < ids.length
          ) {
            heightSum += itemHeight(ids[idx])
            idx++
          }
          const endIndex = idx
          return [startIndex, endIndex]
        }
      : () => {
          const overscanNbItems = Math.floor(overscanPx / itemHeight)
          const containerHeight = ctx.size().height

          let nbItemsRendered = containerHeight
            ? Math.ceil(containerHeight / itemHeight) + overscanNbItems * 2
            : 0

          const scrollTop = scrollTopObs()
          // start index = index du premier élément rendu
          const startIndex = Math.max(
            Math.floor(scrollTop / itemHeight) - overscanNbItems,
            0
          )
          const maxIndex = getItemIds().length
          return [
            Math.min(startIndex, maxIndex),
            Math.min(startIndex + nbItemsRendered, maxIndex),
          ]
        }

    return seq([
      // définit le scroll initial (une seule fois)
      () => scrollTopObs(defaultScrollTop()),
      style({
        position: "relative",
        willChange: "transform",
        overflow: "auto",
      }),
      // hauteur max si self-sizing
      selfSizingHeight &&
        selfSizingMaxItems &&
        style(
          isFunction(itemHeight)
            ? () => ({
                maxHeight: sum(
                  getItemIds()
                    .slice(0, selfSizingMaxItems)
                    .map(itemHeight)
                    .filter(v => v)
                ),
              })
            : { maxHeight: selfSizingMaxItems * itemHeight }
        ),

      onEvent("scroll", ev => {
        setScrollTop(ev.target.scrollTop)
        if (programmaticScroll) {
          programmaticScroll = false
        } else if (getDefaultVisibleItem && disableEnsureItemVisible) {
          getDefaultVisibleItem() != null && disableEnsureItemVisible()
        }
        onScrollCb && onScrollCb(ev)
      }),
      child(
        seq([
          // si option activée, détection dynamique de la largeur disponible pour le contenu, hors scrollbar
          listAvailWidth &&
            sizeDetector(node => {
              const currentWidth = listAvailWidth()
              const newWidth = node.offsetWidth
              if (newWidth !== currentWidth) {
                listAvailWidth(newWidth)
              }
            }),
          style({
            position: "relative",
            //overflow: "hidden", // retiré pour permettre le scroll horizontal si les lignes sont plus larges, à voir si ça peut poser pb dans certains cas ?
          }),
          style(
            isFunction(itemHeight)
              ? () => ({
                  height: sum(
                    getItemIds()
                      .map(itemHeight)
                      .filter(v => v)
                  ),
                })
              : () => ({
                  height: getItemIds().length * itemHeight,
                })
          ),
          listWindow({
            getItemIds,
            getRange,
            createCmp: id => item(create(ctx, { value: id })),
            itemHeight,
            getItemTop,
          }),
        ])
      ),
      getDefaultVisibleItem &&
        attrDefer("scrollTop", () => {
          // on utilise attrDefer pour être sûr que le scrollTop est appliqué après l'application du height (ci-dessus)
          // sinon le scroll ne fonctionnera pas si la hauteur scrollable n'a pas d'abord été mise à jour et que l'on veut scroller au maximum (en bas)
          programmaticScroll = true
          return defaultScrollTop()
        }),
    ])
  })
}
