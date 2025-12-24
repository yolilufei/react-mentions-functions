import React, { Children, useState, useEffect, useRef, useCallback } from 'react'
import {
  applyChangeToValue,
  countSuggestions,
  escapeRegex,
  findStartOfMentionInPlainText,
  getEndOfLastMention,
  getMentions,
  getPlainText,
  getSubstringIndex,
  makeMentionsMarkup,
  mapPlainTextIndex,
  readConfigFromChildren,
  spliceString,
  isIE,
  isNumber,
  keys,
  omit,
  getSuggestionHtmlId,
} from './utils'

import Highlighter from './Highlighter'
import PropTypes from 'prop-types'
import ReactDOM from 'react-dom'
import SuggestionsOverlay from './SuggestionsOverlay'
import { defaultStyle } from './utils'

export const makeTriggerRegex = function(trigger, options = {}) {
  if (trigger instanceof RegExp) {
    return trigger
  } else {
    const { allowSpaceInQuery } = options
    const escapedTriggerChar = escapeRegex(trigger)

    // first capture group is the part to be replaced on completion
    // second capture group is for extracting the search query
    return new RegExp(
      `(?:^|\\s)(${escapedTriggerChar}([^${
        allowSpaceInQuery ? '' : '\\s'
      }${escapedTriggerChar}]*))$`
    )
  }
}

const getDataProvider = function(data, ignoreAccents) {
  if (data instanceof Array) {
    // if data is an array, create a function to query that
    return function(query, callback) {
      const results = []
      for (let i = 0, l = data.length; i < l; ++i) {
        const display = data[i].display || data[i].id
        if (getSubstringIndex(display, query, ignoreAccents) >= 0) {
          results.push(data[i])
        }
      }
      return results
    }
  } else {
    // expect data to be a query function
    return data
  }
}

const KEY = { TAB: 9, RETURN: 13, ESC: 27, UP: 38, DOWN: 40 }

let isComposing = false

const propTypes = {
  /**
   * If set to `true` a regular text input element will be rendered
   * instead of a textarea
   */
  singleLine: PropTypes.bool,
  allowSpaceInQuery: PropTypes.bool,
  allowSuggestionsAboveCursor: PropTypes.bool,
  forceSuggestionsAboveCursor: PropTypes.bool,
  ignoreAccents: PropTypes.bool,
  a11ySuggestionsListLabel: PropTypes.string,

  value: PropTypes.string,
  onKeyDown: PropTypes.func,
  customSuggestionsContainer: PropTypes.func,
  onSelect: PropTypes.func,
  onBlur: PropTypes.func,
  onChange: PropTypes.func,
  suggestionsPortalHost:
    typeof Element === 'undefined'
      ? PropTypes.any
      : PropTypes.PropTypes.instanceOf(Element),
  inputRef: PropTypes.oneOfType([
    PropTypes.func,
    PropTypes.shape({
      current:
        typeof Element === 'undefined'
          ? PropTypes.any
          : PropTypes.instanceOf(Element),
    }),
  ]),
  inputComponent: PropTypes.oneOfType([PropTypes.func, PropTypes.elementType]),

  children: PropTypes.oneOfType([
    PropTypes.element,
    PropTypes.arrayOf(PropTypes.element),
  ]).isRequired,
}

const MentionsInput = (props) => {
  const defaultProps = {
    ignoreAccents: false,
    singleLine: false,
    allowSuggestionsAboveCursor: false,
    onKeyDown: () => null,
    onSelect: () => null,
    onBlur: () => null,
  }

  const mergedProps = { ...defaultProps, ...props }

  const [suggestions, setSuggestions] = useState({})
  const [focusIndex, setFocusIndex] = useState(0)
  const [selectionStart, setSelectionStart] = useState(null)
  const [selectionEnd, setSelectionEnd] = useState(null)
  const [caretPosition, setCaretPosition] = useState(null)
  const [suggestionsPosition, setSuggestionsPosition] = useState({})
  const [setSelectionAfterHandlePaste, setSetSelectionAfterHandlePaste] = useState(false)
  const [setSelectionAfterMentionChange, setSetSelectionAfterMentionChange] = useState(false)
  const [scrollFocusedIntoView, setScrollFocusedIntoView] = useState(false)

  const suggestionsRef = useRef({})
  const queryIdRef = useRef(0)
  const uuidSuggestionsOverlay = useRef(Math.random().toString(16).substring(2))
  const containerElementRef = useRef(null)
  const inputElementRef = useRef(null)
  const highlighterElementRef = useRef(null)
  const suggestionsElementRef = useRef(null)
  const suggestionsMouseDownRef = useRef(false)

  useEffect(() => {
    updateSuggestionsPosition()
  }, [])

  useEffect(() => {
    // maintain selection in case a mention is added/removed causing
    // the cursor to jump to the end
    if (setSelectionAfterMentionChange) {
      setSetSelectionAfterMentionChange(false)
      setSelection(selectionStart, selectionEnd)
    }
    if (setSelectionAfterHandlePaste) {
      setSetSelectionAfterHandlePaste(false)
      setSelection(selectionStart, selectionEnd)
    }
  }, [setSelectionAfterMentionChange, setSelectionAfterHandlePaste])

  const setContainerElement = (el) => {
    containerElementRef.current = el
  }

  const getInputProps = () => {
    let { readOnly, disabled, style } = mergedProps

    // pass all props that neither we, nor substyle, consume through to the input control
    let props = omit(
      mergedProps,
      ['style', 'classNames', 'className'], // substyle props
      keys(propTypes)
    )

    return {
      ...props,
      ...style('input'),

      value: getPlainTextValue(),
      onScroll: updateHighlighterScroll,

      ...(!readOnly &&
        !disabled && {
          onChange: handleChange,
          onSelect: handleSelect,
          onKeyDown: handleKeyDown,
          onBlur: handleBlur,
          onCompositionStart: handleCompositionStart,
          onCompositionEnd: handleCompositionEnd,
          onPaste: handlePaste,
          onCut: handleCut,
          onCopy: handleCopy,
        }),

      ...(isOpened() && {
        role: 'combobox',
        'aria-controls': uuidSuggestionsOverlay.current,
        'aria-expanded': true,
        'aria-autocomplete': 'list',
        'aria-haspopup': 'listbox',
        'aria-activedescendant': getSuggestionHtmlId(
          uuidSuggestionsOverlay.current,
          focusIndex
        ),
      }),
    }
  }

  const renderControl = () => {
    let { singleLine, style, inputComponent: CustomInput } = mergedProps
    let inputProps = getInputProps()

    return (
      <div {...style('control')}>
        {renderHighlighter()}
        {CustomInput
          ? <CustomInput ref={setInputRef} {...inputProps} />
          : singleLine
            ? renderInput(inputProps)
            : renderTextarea(inputProps)
        }
      </div>
    )
  }

  const renderInput = (props) => {
    return <input type="text" ref={setInputRef} {...props} />
  }

  const renderTextarea = (props) => {
    return <textarea ref={setInputRef} {...props} />
  }

  const setInputRef = (el) => {
    inputElementRef.current = el
    const { inputRef } = mergedProps
    if (typeof inputRef === 'function') {
      inputRef(el)
    } else if (inputRef) {
      inputRef.current = el
    }
  }

  const setSuggestionsElement = (el) => {
    suggestionsElementRef.current = el
  }

  const renderSuggestionsOverlay = () => {
    if (!isNumber(selectionStart)) {
      // do not show suggestions when the input does not have the focus
      return null
    }

    const { position, left, top, right } = suggestionsPosition

    const suggestionsNode = (
      <SuggestionsOverlay
        id={uuidSuggestionsOverlay.current}
        style={mergedProps.style('suggestions')}
        position={position}
        left={left}
        top={top}
        right={right}
        focusIndex={focusIndex}
        scrollFocusedIntoView={scrollFocusedIntoView}
        containerRef={setSuggestionsElement}
        suggestions={suggestions}
        customSuggestionsContainer={mergedProps.customSuggestionsContainer}
        onSelect={addMention}
        onMouseDown={handleSuggestionsMouseDown}
        onMouseEnter={handleSuggestionsMouseEnter}
        isLoading={isLoading()}
        isOpened={isOpened()}
        ignoreAccents={mergedProps.ignoreAccents}
        a11ySuggestionsListLabel={mergedProps.a11ySuggestionsListLabel}
      >
        {mergedProps.children}
      </SuggestionsOverlay>
    )
    if (mergedProps.suggestionsPortalHost) {
      return ReactDOM.createPortal(
        suggestionsNode,
        mergedProps.suggestionsPortalHost
      )
    } else {
      return suggestionsNode
    }
  }

  const renderHighlighter = () => {
    const { singleLine, children, value, style } = mergedProps

    return (
      <Highlighter
        containerRef={setHighlighterElement}
        style={style('highlighter')}
        value={value}
        singleLine={singleLine}
        selectionStart={selectionStart}
        selectionEnd={selectionEnd}
        onCaretPositionChange={handleCaretPositionChange}
      >
        {children}
      </Highlighter>
    )
  }

  const setHighlighterElement = (el) => {
    highlighterElementRef.current = el
  }

  const handleCaretPositionChange = (position) => {
    setCaretPosition(position)
  }

  // Returns the text to set as the value of the textarea with all markups removed
  const getPlainTextValue = () => {
    return getPlainText(
      mergedProps.value || '',
      readConfigFromChildren(mergedProps.children)
    )
  }

  const executeOnChange = (event, ...args) => {
    if (mergedProps.onChange) {
      return mergedProps.onChange(event, ...args)
    }

    if (mergedProps.valueLink) {
      return mergedProps.valueLink.requestChange(event.target.value, ...args)
    }
  }

  const handlePaste = (event) => {
    if (event.target !== inputElementRef.current) {
      return
    }
    if (!supportsClipboardActions(event)) {
      return
    }

    event.preventDefault()

    const { value, children } = mergedProps

    const config = readConfigFromChildren(children)

    // use the actual selectionStart & selectionEnd instead of the one stored
    // in state to ensure copy & paste also works on disabled inputs & textareas
    const currentSelectionStart = event.target.selectionStart
    const currentSelectionEnd = event.target.selectionEnd

    const markupStartIndex = mapPlainTextIndex(
      value,
      config,
      currentSelectionStart,
      'START'
    )
    const markupEndIndex = mapPlainTextIndex(value, config, currentSelectionEnd, 'END')

    const pastedMentions = event.clipboardData.getData('text/react-mentions')
    const pastedData = event.clipboardData.getData('text/plain')

    const newValue = spliceString(
      value,
      markupStartIndex,
      markupEndIndex,
      pastedMentions || pastedData
    ).replace(/\r/g, '')

    const newPlainTextValue = getPlainText(newValue, config)

    const eventMock = { target: { ...event.target, value: newValue } }

    executeOnChange(
      eventMock,
      newValue,
      newPlainTextValue,
      getMentions(newValue, config)
    )

    // Move the cursor position to the end of the pasted data
    const startOfMention = findStartOfMentionInPlainText(
      value,
      config,
      currentSelectionStart
    )
    const nextPos =
      (startOfMention || currentSelectionStart) +
      getPlainText(pastedMentions || pastedData, config).length
    setSelectionStart(nextPos)
    setSelectionEnd(nextPos)
    setSetSelectionAfterHandlePaste(true)
  }

  const saveSelectionToClipboard = (event) => {
    // use the actual selectionStart & selectionEnd instead of the one stored
    // in state to ensure copy & paste also works on disabled inputs & textareas
    const selectionStart = inputElementRef.current.selectionStart
    const selectionEnd = inputElementRef.current.selectionEnd
    const { children, value } = mergedProps

    const config = readConfigFromChildren(children)

    const markupStartIndex = mapPlainTextIndex(
      value,
      config,
      selectionStart,
      'START'
    )
    const markupEndIndex = mapPlainTextIndex(value, config, selectionEnd, 'END')

    event.clipboardData.setData(
      'text/plain',
      event.target.value.slice(selectionStart, selectionEnd)
    )
    event.clipboardData.setData(
      'text/react-mentions',
      value.slice(markupStartIndex, markupEndIndex)
    )
  }

  const supportsClipboardActions = (event) => {
    return !!event.clipboardData
  }

  const handleCopy = (event) => {
    if (event.target !== inputElementRef.current) {
      return
    }
    if (!supportsClipboardActions(event)) {
      return
    }

    event.preventDefault()

    saveSelectionToClipboard(event)
  }

  const handleCut = (event) => {
    if (event.target !== inputElementRef.current) {
      return
    }
    if (!supportsClipboardActions(event)) {
      return
    }

    event.preventDefault()

    saveSelectionToClipboard(event)

    const { children, value } = mergedProps

    const config = readConfigFromChildren(children)

    // use the actual selectionStart & selectionEnd instead of the one stored
    // in state to ensure copy & paste also works on disabled inputs & textareas
    const currentSelectionStart = event.target.selectionStart
    const currentSelectionEnd = event.target.selectionEnd

    const markupStartIndex = mapPlainTextIndex(
      value,
      config,
      currentSelectionStart,
      'START'
    )
    const markupEndIndex = mapPlainTextIndex(value, config, currentSelectionEnd, 'END')

    const newValue = [
      value.slice(0, markupStartIndex),
      value.slice(markupEndIndex),
    ].join('')
    const newPlainTextValue = getPlainText(newValue, config)

    const eventMock = {
      target: { ...event.target, value: newPlainTextValue },
    }

    executeOnChange(
      eventMock,
      newValue,
      newPlainTextValue,
      getMentions(value, config)
    )
  }

  // Handle input element's change event
  const handleChange = (ev) => {
    isComposing = false
    if (isIE()) {
      // if we are inside iframe, we need to find activeElement within its contentDocument
      const currentDocument =
        (document.activeElement && document.activeElement.contentDocument) ||
        document
      if (currentDocument.activeElement !== ev.target) {
        // fix an IE bug (blur from empty input element with placeholder attribute trigger "input" event)
        return
      }
    }

    const value = mergedProps.value || ''
    const config = readConfigFromChildren(mergedProps.children)

    let newPlainTextValue = ev.target.value

    let selectionStartBefore = selectionStart;
    if(selectionStartBefore == null) {
      selectionStartBefore = ev.target.selectionStart;
    }

    let selectionEndBefore = selectionEnd;
    if(selectionEndBefore == null) {
      selectionEndBefore = ev.target.selectionEnd;
    }

    // Derive the new value to set by applying the local change in the textarea's plain text
    let newValue = applyChangeToValue(
      value,
      newPlainTextValue,
      {
        selectionStartBefore,
        selectionEndBefore,
        selectionEndAfter: ev.target.selectionEnd,
      },
      config
    )

    // In case a mention is deleted, also adjust the new plain text value
    newPlainTextValue = getPlainText(newValue, config)

    // Save current selection after change to be able to restore caret position after rerendering
    let newSelectionStart = ev.target.selectionStart
    let newSelectionEnd = ev.target.selectionEnd
    let newSetSelectionAfterMentionChange = false

    // Adjust selection range in case a mention will be deleted by the characters outside of the
    // selection range that are automatically deleted
    let startOfMention = findStartOfMentionInPlainText(
      value,
      config,
      newSelectionStart
    )

    if (
      startOfMention !== undefined &&
      selectionEnd > startOfMention
    ) {
      // only if a deletion has taken place
      newSelectionStart =
        startOfMention + (ev.nativeEvent.data ? ev.nativeEvent.data.length : 0)
      newSelectionEnd = newSelectionStart
      newSetSelectionAfterMentionChange = true
    }

    setSelectionStart(newSelectionStart)
    setSelectionEnd(newSelectionEnd)
    setSetSelectionAfterMentionChange(newSetSelectionAfterMentionChange)

    let mentions = getMentions(newValue, config)

    if (ev.nativeEvent.isComposing && newSelectionStart === newSelectionEnd) {
      updateMentionsQueries(inputElementRef.current.value, newSelectionStart)
    }

    // Propagate change
    // let handleChange = this.getOnChange(this.props) || emptyFunction;
    let eventMock = { target: { value: newValue } }
    // this.props.onChange.call(this, eventMock, newValue, newPlainTextValue, mentions);
    executeOnChange(eventMock, newValue, newPlainTextValue, mentions)
  }

  // Handle input element's select event
  const handleSelect = (ev) => {
    // keep track of selection range / caret position
    setSelectionStart(ev.target.selectionStart)
    setSelectionEnd(ev.target.selectionEnd)

    // do nothing while a IME composition session is active
    if (isComposing) return

    // refresh suggestions queries
    const el = inputElementRef.current
    if (ev.target.selectionStart === ev.target.selectionEnd) {
      updateMentionsQueries(el.value, ev.target.selectionStart)
    } else {
      clearSuggestions()
    }

    // sync highlighters scroll position
    updateHighlighterScroll()

    mergedProps.onSelect(ev)
  }

  const handleKeyDown = (ev) => {
    // do not intercept key events if the suggestions overlay is not shown
    const suggestionsCount = countSuggestions(suggestions)

    if (suggestionsCount === 0 || !suggestionsElementRef.current) {
      mergedProps.onKeyDown(ev)

      return
    }

    if (Object.values(KEY).indexOf(ev.keyCode) >= 0) {
      ev.preventDefault()
      ev.stopPropagation()
    }

    switch (ev.keyCode) {
      case KEY.ESC: {
        clearSuggestions()
        return
      }
      case KEY.DOWN: {
        shiftFocus(+1)
        return
      }
      case KEY.UP: {
        shiftFocus(-1)
        return
      }
      case KEY.RETURN: {
        selectFocused()
        return
      }
      case KEY.TAB: {
        selectFocused()
        return
      }
      default: {
        return
      }
    }
  }

  const shiftFocus = (delta) => {
    const suggestionsCount = countSuggestions(suggestions)

    setFocusIndex(
      (suggestionsCount + focusIndex + delta) % suggestionsCount
    )
    setScrollFocusedIntoView(true)
  }

  const selectFocused = () => {
    const { result, queryInfo } = Object.values(suggestions).reduce(
      (acc, { results, queryInfo }) => [
        ...acc,
        ...results.map((result) => ({ result, queryInfo })),
      ],
      []
    )[focusIndex]

    addMention(result, queryInfo)

    setFocusIndex(0)
  }

  const handleBlur = (ev) => {
    const clickedSuggestion = suggestionsMouseDownRef.current
    suggestionsMouseDownRef.current = false

    // only reset selection if the mousedown happened on an element
    // other than the suggestions overlay
    if (!clickedSuggestion) {
      setSelectionStart(null)
      setSelectionEnd(null)
    }

    window.setTimeout(() => {
      updateHighlighterScroll()
    }, 1)

    mergedProps.onBlur(ev, clickedSuggestion)
  }

  const handleSuggestionsMouseDown = (ev) => {
    suggestionsMouseDownRef.current = true
  }

  const handleSuggestionsMouseEnter = (newFocusIndex) => {
    setFocusIndex(newFocusIndex)
    setScrollFocusedIntoView(false)
  }

  const updateSuggestionsPosition = useCallback(() => {
    let currentCaretPosition = caretPosition
    const {
      suggestionsPortalHost,
      allowSuggestionsAboveCursor,
      forceSuggestionsAboveCursor,
    } = {
      suggestionsPortalHost: mergedProps.suggestionsPortalHost,
      allowSuggestionsAboveCursor: mergedProps.allowSuggestionsAboveCursor,
      forceSuggestionsAboveCursor: mergedProps.forceSuggestionsAboveCursor,
    }

    if (!currentCaretPosition || !suggestionsElementRef.current) {
      return
    }

    let suggestions = suggestionsElementRef.current
    let highlighter = highlighterElementRef.current
    // first get viewport-relative position (highlighter is offsetParent of caret):
    const caretOffsetParentRect = highlighter.getBoundingClientRect()
    const caretHeight = getComputedStyleLengthProp(highlighter, 'font-size')
    const viewportRelative = {
      left: caretOffsetParentRect.left + currentCaretPosition.left,
      top: caretOffsetParentRect.top + currentCaretPosition.top + caretHeight,
    }
    const viewportHeight = Math.max(
      document.documentElement.clientHeight,
      window.innerHeight || 0
    )

    if (!suggestions) {
      return
    }

    let position = {}

    // if suggestions menu is in a portal, update position to be releative to its portal node
    if (suggestionsPortalHost) {
      position.position = 'fixed'
      let left = viewportRelative.left
      let top = viewportRelative.top
      // absolute/fixed positioned elements are positioned according to their entire box including margins; so we remove margins here:
      left -= getComputedStyleLengthProp(suggestions, 'margin-left')
      top -= getComputedStyleLengthProp(suggestions, 'margin-top')
      // take into account highlighter/textinput scrolling:
      left -= highlighter.scrollLeft
      top -= highlighter.scrollTop
      // guard for mentions suggestions list clipped by right edge of window
      const viewportWidth = Math.max(
        document.documentElement.clientWidth,
        window.innerWidth || 0
      )
      if (left + suggestions.offsetWidth > viewportWidth) {
        position.left = Math.max(0, viewportWidth - suggestions.offsetWidth)
      } else {
        position.left = left
      }
      // guard for mentions suggestions list clipped by bottom edge of window if allowSuggestionsAboveCursor set to true.
      // Move the list up above the caret if it's getting cut off by the bottom of the window, provided that the list height
      // is small enough to NOT cover up the caret
      if (
        (allowSuggestionsAboveCursor &&
          top + suggestions.offsetHeight > viewportHeight &&
          suggestions.offsetHeight < top - caretHeight) ||
        forceSuggestionsAboveCursor
      ) {
        position.top = Math.max(0, top - suggestions.offsetHeight - caretHeight)
      } else {
        position.top = top
      }
    } else {
      let left = currentCaretPosition.left - highlighter.scrollLeft
      let top = currentCaretPosition.top - highlighter.scrollTop
      // guard for mentions suggestions list clipped by right edge of window
      if (left + suggestions.offsetWidth > containerElementRef.current.offsetWidth) {
        position.right = 0
      } else {
        position.left = left
      }
      // guard for mentions suggestions list clipped by bottom edge of window if allowSuggestionsAboveCursor set to true.
      // move the list up above the caret if it's getting cut off by the bottom of the window, provided that the list height
      // is small enough to NOT cover up the caret
      if (
        (allowSuggestionsAboveCursor &&
          viewportRelative.top -
            highlighter.scrollTop +
            suggestions.offsetHeight >
            viewportHeight &&
          suggestions.offsetHeight <
            caretOffsetParentRect.top - caretHeight - highlighter.scrollTop) ||
        forceSuggestionsAboveCursor
      ) {
        position.top = top - suggestions.offsetHeight - caretHeight
      } else {
        position.top = top
      }
    }

    if (
      position.left === suggestionsPosition.left &&
      position.top === suggestionsPosition.top &&
      position.position === suggestionsPosition.position
    ) {
      return
    }

    setSuggestionsPosition(position)
  }, [caretPosition, suggestionsPosition])

  const updateHighlighterScroll = useCallback(() => {
    const input = inputElementRef.current
    const highlighter = highlighterElementRef.current
    if (!input || !highlighter) {
      // since the invocation of this function is deferred,
      // the whole component may have been unmounted in the meanwhile
      return
    }
    highlighter.scrollLeft = input.scrollLeft
    highlighter.scrollTop = input.scrollTop
    highlighter.height = input.height
  }, [])

  const handleCompositionStart = () => {
    isComposing = true
  }

  const handleCompositionEnd = () => {
    isComposing = false
  }

  const setSelection = (newSelectionStart, newSelectionEnd) => {
    if (newSelectionStart === null || newSelectionEnd === null) return

    const el = inputElementRef.current
    if (el.setSelectionRange) {
      el.setSelectionRange(newSelectionStart, newSelectionEnd)
    } else if (el.createTextRange) {
      const range = el.createTextRange()
      range.collapse(true)
      range.moveEnd('character', newSelectionEnd)
      range.moveStart('character', newSelectionStart)
      range.select()
    }
  }

  const updateMentionsQueries = (plainTextValue, caretPosition) => {
    // Invalidate previous queries. Async results for previous queries will be neglected.
    queryIdRef.current++
    suggestionsRef.current = {}
    setSuggestions({})

    const value = mergedProps.value || ''
    const { children } = mergedProps
    const config = readConfigFromChildren(children)

    const positionInValue = mapPlainTextIndex(
      value,
      config,
      caretPosition,
      'NULL'
    )

    // If caret is inside of mention, do not query
    if (positionInValue === null) {
      return
    }

    // Extract substring in between the end of the previous mention and the caret
    const substringStartIndex = getEndOfLastMention(
      value.substring(0, positionInValue),
      config
    )
    const substring = plainTextValue.substring(
      substringStartIndex,
      caretPosition
    )

    // Check if suggestions have to be shown:
    // Match the trigger patterns of all Mention children on the extracted substring
    React.Children.forEach(children, (child, childIndex) => {
      if (!child) {
        return
      }

      const regex = makeTriggerRegex(child.props.trigger, mergedProps)
      const match = substring.match(regex)
      if (match) {
        const querySequenceStart =
          substringStartIndex + substring.indexOf(match[1], match.index)
        queryData(
          match[2],
          childIndex,
          querySequenceStart,
          querySequenceStart + match[1].length,
          plainTextValue
        )
      }
    })
  }

  const clearSuggestions = () => {
    // Invalidate previous queries. Async results for previous queries will be neglected.
    queryIdRef.current++
    suggestionsRef.current = {}
    setSuggestions({})
    setFocusIndex(0)
  }

  const queryData = (
    query,
    childIndex,
    querySequenceStart,
    querySequenceEnd,
    plainTextValue
  ) => {
    const { children, ignoreAccents } = mergedProps
    const mentionChild = Children.toArray(children)[childIndex]
    const provideData = getDataProvider(mentionChild.props.data, ignoreAccents)
    const syncResult = provideData(
      query,
      updateSuggestions.bind(
        null,
        queryIdRef.current,
        childIndex,
        query,
        querySequenceStart,
        querySequenceEnd,
        plainTextValue
      )
    )
    if (syncResult instanceof Array) {
      updateSuggestions(
        queryIdRef.current,
        childIndex,
        query,
        querySequenceStart,
        querySequenceEnd,
        plainTextValue,
        syncResult
      )
    }
  }

  const updateSuggestions = (
    queryId,
    childIndex,
    query,
    querySequenceStart,
    querySequenceEnd,
    plainTextValue,
    results
  ) => {
    // neglect async results from previous queries
    if (queryId !== queryIdRef.current) return

    // save in property so that multiple sync state updates from different mentions sources
    // won't overwrite each other
    suggestionsRef.current = {
      ...suggestionsRef.current,
      [childIndex]: {
        queryInfo: {
          childIndex,
          query,
          querySequenceStart,
          querySequenceEnd,
          plainTextValue,
        },
        results,
      },
    }

    const suggestionsCount = countSuggestions(suggestionsRef.current)
    setSuggestions(suggestionsRef.current)
    setFocusIndex(
      focusIndex >= suggestionsCount
        ? Math.max(suggestionsCount - 1, 0)
        : focusIndex
    )
  }

  const addMention = (
    { id, display },
    { childIndex, querySequenceStart, querySequenceEnd, plainTextValue }
  ) => {
    // Insert mention in the marked up value at the correct position
    const value = mergedProps.value || ''
    const config = readConfigFromChildren(mergedProps.children)
    const mentionsChild = Children.toArray(mergedProps.children)[childIndex]
    const {
      markup,
      displayTransform,
      appendSpaceOnAdd,
      onAdd,
    } = mentionsChild.props

    const start = mapPlainTextIndex(value, config, querySequenceStart, 'START')
    const end = start + querySequenceEnd - querySequenceStart

    let insert = makeMentionsMarkup(markup, id, display)

    if (appendSpaceOnAdd) {
      insert += ' '
    }
    const newValue = spliceString(value, start, end, insert)

    // Refocus input and set caret position to end of mention
    inputElementRef.current.focus()

    let displayValue = displayTransform(id, display)
    if (appendSpaceOnAdd) {
      displayValue += ' '
    }
    const newCaretPosition = querySequenceStart + displayValue.length
    setSelectionStart(newCaretPosition)
    setSelectionEnd(newCaretPosition)
    setSetSelectionAfterMentionChange(true)

    // Propagate change
    const eventMock = { target: { value: newValue } }
    const mentions = getMentions(newValue, config)
    const newPlainTextValue = spliceString(
      plainTextValue,
      querySequenceStart,
      querySequenceEnd,
      displayValue
    )

    executeOnChange(eventMock, newValue, newPlainTextValue, mentions)

    if (onAdd) {
      onAdd(id, display, start, end)
    }

    // Make sure the suggestions overlay is closed
    clearSuggestions()
  }

  const isLoading = () => {
    let isLoading = false
    React.Children.forEach(mergedProps.children, function(child) {
      isLoading = isLoading || (child && child.props.isLoading)
    })
    return isLoading
  }

  const isOpened = () =>
    isNumber(selectionStart) &&
    (countSuggestions(suggestions) !== 0 || isLoading())

  return (
    <div ref={setContainerElement} {...mergedProps.style}>
      {renderControl()}
      {renderSuggestionsOverlay()}
    </div>
  )
}

/**
 * Returns the computed length property value for the provided element.
 * Note: According to spec and testing, can count on length values coming back in pixels. See https://developer.mozilla.org/en-US/docs/Web/CSS/used_value#Difference_from_computed_value
 */
const getComputedStyleLengthProp = (forElement, propertyName) => {
  const length = parseFloat(
    window.getComputedStyle(forElement, null).getPropertyValue(propertyName)
  )
  return isFinite(length) ? length : 0
}

const isMobileSafari =
  typeof navigator !== 'undefined' &&
  /iPhone|iPad|iPod/i.test(navigator.userAgent)

const styled = defaultStyle(
  {
    position: 'relative',
    overflowY: 'visible',

    input: {
      display: 'block',
      width: '100%',
      position: 'absolute',
      margin: 0,
      top: 0,
      left: 0,
      boxSizing: 'border-box',
      backgroundColor: 'transparent',
      fontFamily: 'inherit',
      fontSize: 'inherit',
      letterSpacing: 'inherit',
    },

    '&multiLine': {
      input: {
        height: '100%',
        bottom: 0,
        overflow: 'hidden',
        resize: 'none',

        // fix weird textarea padding in mobile Safari (see: http://stackoverflow.com/questions/6890149/remove-3-pixels-in-ios-webkit-textarea)
        ...(isMobileSafari
          ? {
              marginTop: 1,
              marginLeft: -3,
            }
          : null),
      },
    },
  },
  ({ singleLine }) => ({
    '&singleLine': singleLine,
    '&multiLine': !singleLine,
  })
)

export default styled(MentionsInput)
